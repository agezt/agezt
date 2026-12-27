//! Integration tests against an in-process mock daemon built on the standard
//! library's `TcpListener` — no third-party HTTP or test framework, mirroring
//! the TypeScript SDK's `node:http` mock. The mock speaks real HTTP/1.1
//! (Content-Length for JSON, chunked transfer-encoding for the SSE stream), so
//! these exercise the client's actual transport path end to end.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

use agezt::{Client, Error};

/// Spawn the mock daemon on an ephemeral port; return its base URL.
fn start_mock() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    thread::spawn(move || {
        for stream in listener.incoming() {
            if let Ok(stream) = stream {
                thread::spawn(move || handle(stream));
            }
        }
    });
    format!("http://127.0.0.1:{}", addr.port())
}

struct Req {
    method: String,
    path: String,
    authorized: bool,
    tenant: Option<String>,
    body: String,
}

fn read_request(stream: &TcpStream) -> Option<Req> {
    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.to_string();

    let mut content_length = 0usize;
    let mut authorized = false;
    let mut tenant = None;
    loop {
        let mut h = String::new();
        let n = reader.read_line(&mut h).ok()?;
        if n == 0 {
            break;
        }
        let h = h.trim_end_matches(['\r', '\n']);
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "content-length" {
                content_length = val.parse().unwrap_or(0);
            } else if key == "authorization" && val == "Bearer testtoken" {
                authorized = true;
            } else if key == "x-agezt-tenant" {
                tenant = Some(val.to_string());
            }
        }
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader.read_exact(&mut body).ok()?;
    }
    Some(Req {
        method,
        path,
        authorized,
        tenant,
        body: String::from_utf8_lossy(&body).into_owned(),
    })
}

fn write_json(stream: &mut TcpStream, code: u16, body: &str) {
    let resp = format!(
        "HTTP/1.1 {code} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
}

fn write_sse(stream: &mut TcpStream, frames: &[&str]) {
    let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
    let _ = stream.write_all(head.as_bytes());
    for frame in frames {
        // Each frame is its own HTTP chunk, so the client must reassemble SSE
        // frames across chunk boundaries.
        let _ = stream.write_all(format!("{:x}\r\n", frame.len()).as_bytes());
        let _ = stream.write_all(frame.as_bytes());
        let _ = stream.write_all(b"\r\n");
    }
    let _ = stream.write_all(b"0\r\n\r\n");
}

/// Pull the value of a `"key":"…"` string field out of a JSON object body.
fn extract_str(body: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\":\"");
    let start = body.find(&needle)? + needle.len();
    let rest = &body[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn handle(mut stream: TcpStream) {
    let req = match read_request(&stream) {
        Some(r) => r,
        None => return,
    };
    if !req.authorized {
        write_json(
            &mut stream,
            401,
            r#"{"error":{"type":"unauthorized","message":"missing or invalid token"}}"#,
        );
        return;
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/api/v1/health") => {
            // Reflect the tenant header (when present) into `version` so a test
            // can prove X-Agezt-Tenant was transmitted.
            let version = req.tenant.as_deref().unwrap_or("test");
            let body = format!(
                r#"{{"status":"ok","version":"{version}","default_model":"m","model_count":1}}"#
            );
            write_json(&mut stream, 200, &body);
        }
        ("GET", "/api/v1/models") => {
            write_json(&mut stream, 200, r#"{"default":"m","models":["m","n"]}"#)
        }
        ("GET", p) if p.starts_with("/api/v1/runs/") => write_json(
            &mut stream,
            200,
            r#"{"correlation_id":"c1","count":2,"events":[{"seq":1},{"seq":2}]}"#,
        ),
        ("POST", "/api/v1/runs") => {
            if extract_str(&req.body, "intent").as_deref() == Some("boom") {
                write_json(
                    &mut stream,
                    502,
                    r#"{"correlation_id":"c2","model":"m","status":"failed","error":"provider exploded"}"#,
                );
            } else if req.body.contains("\"stream\":true") {
                write_sse(
                    &mut stream,
                    &[
                        "event: start\ndata: {\"correlation_id\":\"c3\",\"model\":\"m\"}\n\n",
                        "event: token\ndata: {\"text\":\"hel\"}\n\n",
                        ": heartbeat\n\n",
                        "event: token\ndata: {\"text\":\"lo\"}\n\n",
                        "event: done\ndata: {\"correlation_id\":\"c3\",\"status\":\"completed\",\"answer\":\"hello\"}\n\n",
                    ],
                );
            } else {
                let model = extract_str(&req.body, "model").unwrap_or_else(|| "m".to_string());
                let body = format!(
                    r#"{{"correlation_id":"c4","model":"{model}","status":"completed","answer":"pong"}}"#
                );
                write_json(&mut stream, 200, &body);
            }
        }
        // Mailbox (M937): canned shapes mirroring the daemon's REST responses.
        ("POST", "/api/v1/mailbox/messages") => {
            // Echo the addressing fields back so a test proves they were sent.
            let from = extract_str(&req.body, "from").unwrap_or_default();
            let to = extract_str(&req.body, "to").unwrap_or_default();
            let help = req.body.contains("\"help\":true");
            let body = format!(
                r#"{{"message":{{"id":"m-1","topic":"dm","from":"{from}","to":"{to}","text":"hi","help":{help},"ts_unix_ms":1700000000000}}}}"#
            );
            write_json(&mut stream, 201, &body);
        }
        ("GET", p) if p.starts_with("/api/v1/mailbox/inbox") => {
            // Reflect the query so a test proves name/all/limit were encoded.
            let body = format!(
                r#"{{"name":"r","waiting":[{{"id":"m-1","topic":"dm","from":"myapp","to":"researcher","text":"{}","ts_unix_ms":1700000000000}}],"count":1}}"#,
                p.trim_start_matches("/api/v1/mailbox/inbox?")
            );
            write_json(&mut stream, 200, &body);
        }
        ("POST", "/api/v1/mailbox/messages/m-1/ack") => {
            let by = extract_str(&req.body, "by").unwrap_or_default();
            let body = format!(r#"{{"acked":true,"id":"m-1","by":"{by}"}}"#);
            write_json(&mut stream, 200, &body);
        }
        ("POST", p) if p.ends_with("/ack") => write_json(
            &mut stream,
            404,
            r#"{"error":{"type":"not_found","message":"no message"}}"#,
        ),
        ("GET", "/api/v1/mailbox/messages/m-1/replies") => write_json(
            &mut stream,
            200,
            r#"{"id":"m-1","replies":[{"id":"m-2","topic":"dm","from":"researcher","to":"myapp","reply_to":"m-1","text":"prod-eu","ts_unix_ms":1700000000001}],"count":1}"#,
        ),
        ("GET", p) if p.starts_with("/api/v1/mailbox/messages") => write_json(
            &mut stream,
            200,
            r#"{"messages":[{"id":"m-1","topic":"status","from":"myapp","text":"shipped","ts_unix_ms":1700000000000}],"count":1}"#,
        ),
        ("GET", "/api/v1/mailbox/topics") => {
            write_json(&mut stream, 200, r#"{"topics":{"dm":2,"status":1}}"#)
        }
        ("GET", p) if p.starts_with("/api/v1/mailbox/watch") => {
            // A finite SSE stream: ready, keepalive, one mail, then EOF. The
            // query is reflected into the mail text so a test can assert the
            // name/topic were encoded on the wire.
            let q = p
                .trim_start_matches("/api/v1/mailbox/watch")
                .trim_start_matches('?');
            let mail = format!(
                "event: mail\ndata: {{\"id\":\"m-9\",\"topic\":\"dm\",\"from\":\"myapp\",\"to\":\"researcher\",\"text\":\"{q}\",\"ts_unix_ms\":1700000000000}}\n\n"
            );
            write_sse(
                &mut stream,
                &[
                    "event: ready\ndata: {\"name\":\"researcher\"}\n\n",
                    ": keepalive\n\n",
                    &mail,
                ],
            );
        }
        _ => write_json(
            &mut stream,
            404,
            r#"{"error":{"type":"not_found","message":"nope"}}"#,
        ),
    }
}

fn client(base: &str, token: &str) -> Client {
    Client::new(base, token).with_timeout(Duration::from_secs(5))
}

#[test]
fn health() {
    let base = start_mock();
    let h = client(&base, "testtoken").health().unwrap();
    assert_eq!(h.status, "ok");
    assert_eq!(h.version, "test");
    assert_eq!(h.default_model, "m");
    assert_eq!(h.model_count, 1);
}

#[test]
fn models() {
    let base = start_mock();
    let m = client(&base, "testtoken").models().unwrap();
    assert_eq!(m.default, "m");
    assert_eq!(m.models, vec!["m".to_string(), "n".to_string()]);
}

#[test]
fn run_forwards_model_and_returns_answer() {
    let base = start_mock();
    // A model distinct from the server default proves it was forwarded: the
    // mock echoes back whatever `model` it parsed from the request body.
    let r = client(&base, "testtoken")
        .run("ping", Some("special"))
        .unwrap();
    assert_eq!(r.status, "completed");
    assert_eq!(r.answer, "pong");
    assert_eq!(r.correlation_id, "c4");
    assert_eq!(r.model, "special");
}

#[test]
fn failed_run_is_api_error_502() {
    let base = start_mock();
    let err = client(&base, "testtoken").run("boom", None).unwrap_err();
    match err {
        Error::Api {
            status,
            kind,
            message,
        } => {
            assert_eq!(status, 502);
            assert_eq!(kind, "failed");
            assert!(message.contains("provider exploded"), "got {message:?}");
        }
        other => panic!("expected Api error, got {other:?}"),
    }
}

#[test]
fn run_stream_yields_frames_and_reassembles_tokens() {
    let base = start_mock();
    let c = client(&base, "testtoken");
    let events: Vec<_> = c
        .run_stream("hi", None)
        .unwrap()
        .map(|e| e.unwrap())
        .collect();

    let names: Vec<&str> = events.iter().map(|e| e.event.as_str()).collect();
    assert_eq!(names, vec!["start", "token", "token", "done"]);

    let tokens: String = events
        .iter()
        .filter(|e| e.event == "token")
        .filter_map(|e| e.data.str("text").map(String::from))
        .collect();
    assert_eq!(tokens, "hello");

    let last = events.last().unwrap();
    assert_eq!(last.data.str("answer"), Some("hello"));
    assert_eq!(last.data.str("correlation_id"), Some("c3"));
}

#[test]
fn get_run_returns_event_arc() {
    let base = start_mock();
    let arc = client(&base, "testtoken").get_run("c1").unwrap();
    assert_eq!(arc.correlation_id, "c1");
    assert_eq!(arc.count, 2);
    assert_eq!(arc.events.len(), 2);
    assert_eq!(
        arc.events[0].get("seq").and_then(agezt::Value::as_i64),
        Some(1)
    );
}

#[test]
fn bad_token_is_api_error_401() {
    let base = start_mock();
    let err = client(&base, "WRONG").health().unwrap_err();
    match err {
        Error::Api { status, kind, .. } => {
            assert_eq!(status, 401);
            assert_eq!(kind, "unauthorized");
        }
        other => panic!("expected Api error, got {other:?}"),
    }
}

#[test]
fn tenant_header_is_transmitted() {
    let base = start_mock();
    // The mock reflects the X-Agezt-Tenant header into `version`, so a non-default
    // value proves the header was actually sent on the wire.
    let c = Client::new(&base, "testtoken")
        .with_tenant("acme")
        .with_timeout(Duration::from_secs(5));
    assert_eq!(c.health().unwrap().version, "acme");

    // Without a tenant, the mock falls back to "test".
    assert_eq!(client(&base, "testtoken").health().unwrap().version, "test");
}

#[test]
fn mailbox_send_and_broadcast() {
    let base = start_mock();
    let c = client(&base, "testtoken");

    let draft = agezt::MailDraft {
        from: "myapp".to_string(),
        to: "researcher".to_string(),
        text: "deploy target?".to_string(),
        ..agezt::MailDraft::default()
    };
    let m = c.mailbox_send(&draft).unwrap();
    assert_eq!(m.id, "m-1");
    assert_eq!(m.from, "myapp");
    assert_eq!(m.to, "researcher");
    assert_eq!(m.ts_unix_ms, 1_700_000_000_000);

    // Broadcast targets every inbox ("*"); the mock echoes `to` back.
    let b = c.mailbox_broadcast("myapp", "heads-up").unwrap();
    assert_eq!(b.to, "*");

    // The help flag survives the round trip.
    let h = c
        .mailbox_send(&agezt::MailDraft {
            from: "w".to_string(),
            text: "stuck".to_string(),
            help: true,
            ..agezt::MailDraft::default()
        })
        .unwrap();
    assert!(h.help);
}

#[test]
fn mailbox_inbox_encodes_query() {
    let base = start_mock();
    // The mock reflects the query string into the message text, proving
    // name/all/limit were encoded on the wire.
    let mails = client(&base, "testtoken")
        .mailbox_inbox("researcher", true, 5)
        .unwrap();
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].text, "name=researcher&all=true&limit=5");
}

#[test]
fn mailbox_ack_and_unknown_id() {
    let base = start_mock();
    let c = client(&base, "testtoken");
    c.mailbox_ack("m-1", "researcher").unwrap();

    let err = c.mailbox_ack("nope", "researcher").unwrap_err();
    match err {
        Error::Api { status, .. } => assert_eq!(status, 404),
        other => panic!("expected Api error, got {other:?}"),
    }
}

#[test]
fn mailbox_replies_messages_topics() {
    let base = start_mock();
    let c = client(&base, "testtoken");

    let reps = c.mailbox_replies("m-1", 0).unwrap();
    assert_eq!(reps.len(), 1);
    assert_eq!(reps[0].reply_to, "m-1");
    assert_eq!(reps[0].text, "prod-eu");

    let msgs = c.mailbox_messages("status", 3).unwrap();
    assert_eq!(msgs.len(), 1);
    assert_eq!(msgs[0].topic, "status");

    let topics = c.mailbox_topics().unwrap();
    assert_eq!(topics.get("dm"), Some(&2));
    assert_eq!(topics.get("status"), Some(&1));
}

#[test]
fn mailbox_watch_yields_mail_frames_only() {
    let base = start_mock();
    let mails: Vec<_> = client(&base, "testtoken")
        .mailbox_watch("researcher", "")
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    // ready + keepalive frames are skipped; the one mail frame arrives with
    // the query (reflected by the mock) proving name= was encoded.
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].id, "m-9");
    assert_eq!(mails[0].text, "name=researcher");
}

#[test]
fn a_run_stream_that_is_cut_off_is_an_error() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let server = thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let req = read_request(&stream).unwrap();
        stream
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\nevent: start\ndata: {}\n\n")
            .unwrap();
        req.body
    });
    let c = Client::new(url, "testtoken").with_timeout(Duration::from_secs(5));
    let got: Vec<_> = c.run_stream_as("cook", "hi", None).unwrap().collect();
    assert_eq!(got.len(), 2);
    assert!(got[0].is_ok());
    assert!(matches!(got[1], Err(Error::Transport(_))));
    assert!(server.join().unwrap().contains(r#""agent":"cook""#));
}
