//! The blocking [`Client`] for a running Agezt daemon's REST API.

use std::io::BufRead;
use std::time::Duration;

use crate::errors::{Error, Result};
use crate::generated::{
    paths, ApiError, Health, Mail, MailAck, MailDraft, MailboxInbox, MailboxMessages,
    MailboxReplies, MailboxSent, MailboxTopics, Models, RunArc, RunRequest, RunResult,
};
use crate::http::{self, BodyReader, Target};
use crate::json::Value;

/// One Server-Sent Event from a streaming run. `event` is one of `start`,
/// `token`, `done`, `error`; `data` is the decoded JSON payload (e.g.
/// `{"text": "…"}` for a `token`).
///
/// This one is the SDK's own: a stream frame is not a contract row, so it has
/// no generated counterpart.
#[derive(Debug, Clone)]
pub struct StreamEvent {
    pub event: String,
    pub data: Value,
}

/// A client for a running Agezt daemon's REST API.
///
/// ```no_run
/// use agezt::Client;
/// # fn main() -> agezt::Result<()> {
/// let c = Client::new("http://127.0.0.1:8800", "<token>");
/// println!("{}", c.health()?.version);
/// let r = c.run("summarise the latest commits", None)?;
/// println!("{}", r.answer);
/// for ev in c.run_stream("write a haiku about Go", None)? {
///     let ev = ev?;
///     if ev.event == "token" {
///         print!("{}", ev.data.str("text").unwrap_or(""));
///     }
/// }
/// # Ok(())
/// # }
/// ```
#[derive(Debug, Clone)]
pub struct Client {
    base_url: String,
    token: String,
    timeout: Duration,
    run_timeout: Duration,
    tenant: Option<String>,
}

impl Client {
    /// Create a client for the daemon at `base_url` (e.g.
    /// `http://127.0.0.1:8800`) authenticating with `token` (the daemon's admin
    /// token or a tenant token). A request waits 30 seconds, a run ten minutes: an
    /// agent needs time for its work.
    pub fn new(base_url: impl Into<String>, token: impl Into<String>) -> Client {
        Client {
            base_url: base_url.into().trim_end_matches('/').to_string(),
            token: token.into(),
            timeout: Duration::from_secs(30),
            run_timeout: Duration::from_secs(600),
            tenant: None,
        }
    }

    /// Set the timeout of every request, runs included (connect + read).
    pub fn with_timeout(mut self, timeout: Duration) -> Client {
        self.timeout = timeout;
        self.run_timeout = timeout;
        self
    }

    /// Target an isolated tenant on a multi-tenant daemon (sent as the
    /// `X-Agezt-Tenant` header).
    pub fn with_tenant(mut self, tenant: impl Into<String>) -> Client {
        self.tenant = Some(tenant.into());
        self
    }

    // --- public API -------------------------------------------------------

    /// The daemon's liveness + version summary.
    pub fn health(&self) -> Result<Health> {
        let v = self.get_json(paths::HEALTH)?;
        Ok(Health::from_value(&v))
    }

    /// The default model id and the full set of available model ids.
    pub fn models(&self) -> Result<Models> {
        let v = self.get_json(paths::MODELS)?;
        Ok(Models::from_value(&v))
    }

    /// Execute an intent and return the final answer (blocking). `model`
    /// optionally selects the model (and thereby its provider).
    ///
    /// Returns [`Error::Api`] if the run fails or the request is rejected.
    pub fn run(&self, intent: &str, model: Option<&str>) -> Result<RunResult> {
        self.run_request(intent, model, None)
    }

    /// [`Client::run`] with the named agent instead of the general one.
    pub fn run_as(&self, agent: &str, intent: &str, model: Option<&str>) -> Result<RunResult> {
        self.run_request(intent, model, Some(agent))
    }

    fn run_request(
        &self,
        intent: &str,
        model: Option<&str>,
        agent: Option<&str>,
    ) -> Result<RunResult> {
        let body = run_body(intent, model, agent, false);
        let v = self.post_json(paths::RUN, &body)?;
        Ok(RunResult::from_value(&v))
    }

    /// Execute an intent, returning an iterator of [`StreamEvent`]s
    /// (`start`/`token`/`done`/`error`) as the agent produces them. Each item
    /// is a [`Result`] so a mid-stream transport failure surfaces in the loop.
    pub fn run_stream(&self, intent: &str, model: Option<&str>) -> Result<RunStream> {
        self.stream_request(intent, model, None)
    }

    /// [`Client::run_stream`] with the named agent instead of the general one.
    pub fn run_stream_as(
        &self,
        agent: &str,
        intent: &str,
        model: Option<&str>,
    ) -> Result<RunStream> {
        self.stream_request(intent, model, Some(agent))
    }

    fn stream_request(
        &self,
        intent: &str,
        model: Option<&str>,
        agent: Option<&str>,
    ) -> Result<RunStream> {
        let body = run_body(intent, model, agent, true);
        let resp = self.send(
            "POST",
            paths::RUN,
            Some(body.as_bytes()),
            "text/event-stream",
        )?;
        if !(200..300).contains(&resp.status) {
            return Err(api_error(resp.status, &resp.read_text()?));
        }
        Ok(RunStream {
            lines: resp.body.into_lines(),
            done: false,
            run: true,
        })
    }

    /// The journaled event arc of a past run.
    pub fn get_run(&self, correlation_id: &str) -> Result<RunArc> {
        let path = paths::RUN_ARC.replace("{id}", &percent_encode(correlation_id));
        let v = self.get_json(&path)?;
        Ok(RunArc::from_value(&v))
    }

    // --- mailbox (the shared inter-agent message board, M937) --------------

    /// Leave a message on the shared mailbox. See [`MailDraft`] for the
    /// addressing rules.
    pub fn mailbox_send(&self, draft: &MailDraft) -> Result<Mail> {
        let body = draft.to_value().to_json();
        let v = self.post_json(paths::MAILBOX_MESSAGES, &body)?;
        Ok(MailboxSent::from_value(&v).message)
    }

    /// Send an announcement to EVERY inbox except the sender's.
    pub fn mailbox_broadcast(&self, from: &str, text: &str) -> Result<Mail> {
        self.mailbox_send(&MailDraft {
            from: from.to_string(),
            to: "*".to_string(),
            text: text.to_string(),
            ..MailDraft::default()
        })
    }

    /// What waits for `name`, newest first: messages addressed to it plus
    /// broadcasts it didn't send. Answered/acked messages are dropped unless
    /// `include_read`. `limit == 0` uses the daemon default (50).
    pub fn mailbox_inbox(&self, name: &str, include_read: bool, limit: u32) -> Result<Vec<Mail>> {
        let mut path = format!("{}?name={}", paths::MAILBOX_INBOX, percent_encode(name));
        if include_read {
            path.push_str("&all=true");
        }
        if limit > 0 {
            path.push_str(&format!("&limit={limit}"));
        }
        let v = self.get_json(&path)?;
        Ok(MailboxInbox::from_value(&v).waiting)
    }

    /// Mark a message read for one reader (it leaves that reader's inbox
    /// without a reply). Per-reader and idempotent.
    pub fn mailbox_ack(&self, message_id: &str, by: &str) -> Result<()> {
        let body = MailAck { by: by.to_string() }.to_value().to_json();
        let path = paths::MAILBOX_ACK.replace("{id}", &percent_encode(message_id));
        self.post_json(&path, &body)?;
        Ok(())
    }

    /// The answers to a sent message, oldest first (conversation order).
    /// `limit == 0` uses the daemon default (50).
    pub fn mailbox_replies(&self, message_id: &str, limit: u32) -> Result<Vec<Mail>> {
        let mut path = paths::MAILBOX_REPLIES.replace("{id}", &percent_encode(message_id));
        if limit > 0 {
            path.push_str(&format!("?limit={limit}"));
        }
        let v = self.get_json(&path)?;
        Ok(MailboxReplies::from_value(&v).replies)
    }

    /// Recent mailbox messages, newest first, optionally filtered to one
    /// topic. `limit == 0` uses the daemon default (50).
    pub fn mailbox_messages(&self, topic: &str, limit: u32) -> Result<Vec<Mail>> {
        let mut path = String::from(paths::MAILBOX_MESSAGES);
        let mut sep = '?';
        if !topic.is_empty() {
            path.push_str(&format!("{sep}topic={}", percent_encode(topic)));
            sep = '&';
        }
        if limit > 0 {
            path.push_str(&format!("{sep}limit={limit}"));
        }
        let v = self.get_json(&path)?;
        Ok(MailboxMessages::from_value(&v).messages)
    }

    /// Stream new mail the moment it lands — the push counterpart of polling
    /// [`Client::mailbox_inbox`]. `name` watches one agent/app's mail
    /// (messages addressed to it plus broadcasts it didn't send); `topic`
    /// watches one topic; both empty tails every board message. The server's
    /// first frame is a `ready` marker (skipped here) — messages sent after
    /// the iterator is obtained are guaranteed delivered. Iterates until the
    /// connection closes; raise the client timeout for long quiet watches.
    pub fn mailbox_watch(&self, name: &str, topic: &str) -> Result<MailWatch> {
        let mut path = String::from(paths::MAILBOX_WATCH);
        let mut sep = '?';
        if !name.is_empty() {
            path.push_str(&format!("{sep}name={}", percent_encode(name)));
            sep = '&';
        }
        if !topic.is_empty() {
            path.push_str(&format!("{sep}topic={}", percent_encode(topic)));
        }
        let resp = self.send("GET", &path, None, "text/event-stream")?;
        if !(200..300).contains(&resp.status) {
            return Err(api_error(resp.status, &resp.read_text()?));
        }
        Ok(MailWatch {
            inner: RunStream {
                lines: resp.body.into_lines(),
                done: false,
                run: false,
            },
        })
    }

    /// The mailbox's topics with their message counts.
    pub fn mailbox_topics(&self) -> Result<std::collections::BTreeMap<String, i64>> {
        let v = self.get_json(paths::MAILBOX_TOPICS)?;
        Ok(MailboxTopics::from_value(&v).topics)
    }

    // --- internals --------------------------------------------------------

    fn get_json(&self, path: &str) -> Result<Value> {
        let resp = self.send("GET", path, None, "application/json")?;
        self.read_json(resp)
    }

    fn post_json(&self, path: &str, body: &str) -> Result<Value> {
        let resp = self.send("POST", path, Some(body.as_bytes()), "application/json")?;
        self.read_json(resp)
    }

    fn read_json(&self, resp: http::Response) -> Result<Value> {
        let status = resp.status;
        let text = resp.read_text()?;
        if !(200..300).contains(&status) {
            return Err(api_error(status, &text));
        }
        if text.trim().is_empty() {
            return Ok(Value::Object(Default::default()));
        }
        Value::parse(&text).map_err(|e| {
            Error::Transport(format!(
                "{} is not the REST API of agezt (AGEZT_REST_ADDR): {e}",
                self.base_url
            ))
        })
    }

    fn send(
        &self,
        method: &str,
        path: &str,
        body: Option<&[u8]>,
        accept: &str,
    ) -> Result<http::Response> {
        let target = Target::parse(&self.base_url)?;
        let auth = format!("Bearer {}", self.token);
        let mut headers: Vec<(&str, &str)> = vec![("Authorization", &auth), ("Accept", accept)];
        if body.is_some() {
            headers.push(("Content-Type", "application/json"));
        }
        if let Some(t) = &self.tenant {
            headers.push(("X-Agezt-Tenant", t));
        }
        let timeout = if path == paths::RUN {
            self.run_timeout
        } else {
            self.timeout
        };
        http::request(&target, method, path, &headers, body, timeout).map_err(Error::from)
    }
}

/// The streaming-run iterator returned by [`Client::run_stream`].
pub struct RunStream {
    lines: std::io::BufReader<BodyReader>,
    done: bool,
    /// A run says how it ended; a watch just stops.
    run: bool,
}

impl Iterator for RunStream {
    type Item = Result<StreamEvent>;

    fn next(&mut self) -> Option<Result<StreamEvent>> {
        if self.done {
            return None;
        }
        let mut event = String::from("message");
        let mut data_lines: Vec<String> = Vec::new();
        loop {
            let mut raw = String::new();
            match self.lines.read_line(&mut raw) {
                Ok(0) => {
                    // EOF: flush a trailing frame with no terminating blank line.
                    self.done = true;
                    if data_lines.is_empty() {
                        return self.run.then(|| {
                            Err(Error::Transport(
                                "the connection ended before the run did".to_string(),
                            ))
                        });
                    }
                    return Some(Ok(make_event(event, &data_lines)));
                }
                Ok(_) => {}
                Err(e) => {
                    self.done = true;
                    return Some(Err(Error::Transport(e.to_string())));
                }
            }
            let line = raw.trim_end_matches(['\r', '\n']);
            if line.is_empty() {
                if data_lines.is_empty() {
                    // A blank line with no preceding data: keep scanning.
                    continue;
                }
                self.done = self.run && (event == "done" || event == "error");
                return Some(Ok(make_event(event, &data_lines)));
            }
            if line.starts_with(':') {
                continue; // SSE comment / heartbeat
            }
            if let Some(rest) = line.strip_prefix("event:") {
                event = rest.trim().to_string();
            } else if let Some(rest) = line.strip_prefix("data:") {
                data_lines.push(rest.strip_prefix(' ').unwrap_or(rest).to_string());
            }
        }
    }
}

/// The watch iterator returned by [`Client::mailbox_watch`]: each item is one
/// newly-landed [`Mail`] (the SSE `mail` frames; `ready` and keepalives are
/// skipped). Built on the same SSE reader as [`RunStream`].
pub struct MailWatch {
    inner: RunStream,
}

impl Iterator for MailWatch {
    type Item = Result<Mail>;

    fn next(&mut self) -> Option<Result<Mail>> {
        loop {
            match self.inner.next()? {
                Err(e) => return Some(Err(e)),
                Ok(ev) if ev.event == "mail" => return Some(Ok(Mail::from_value(&ev.data))),
                Ok(_) => {} // ready / unknown frames
            }
        }
    }
}

fn make_event(event: String, data_lines: &[String]) -> StreamEvent {
    let joined = data_lines.join("\n");
    let data = Value::parse(&joined).unwrap_or_else(|_| {
        let mut m = std::collections::BTreeMap::new();
        m.insert("raw".to_string(), Value::Str(joined));
        Value::Object(m)
    });
    StreamEvent { event, data }
}

fn run_body(intent: &str, model: Option<&str>, agent: Option<&str>, stream: bool) -> String {
    let request = RunRequest {
        intent: intent.to_string(),
        model: model.unwrap_or("").to_string(),
        agent: agent.unwrap_or("").to_string(),
        stream,
    };
    request.to_value().to_json()
}

/// Map a non-2xx response body to an [`Error::Api`]. Understands both
/// `{"error": {"type", "message"}}` and the failed-run `{"status", "error"}`.
fn api_error(status: u16, body: &str) -> Error {
    let mut kind = String::new();
    let mut message = String::new();
    if let Ok(v) = Value::parse(body) {
        match v.get("error") {
            Some(err @ Value::Object(_)) => {
                let e = ApiError::from_value(err);
                kind = e.kind;
                message = e.message;
            }
            Some(Value::Str(s)) => {
                // failed-run body: {"status": "failed", "error": "…"}
                kind = v.str("status").unwrap_or("").to_string();
                message = s.clone();
            }
            _ => {}
        }
    }
    Error::Api {
        status,
        kind,
        message,
    }
}

/// Percent-encode a path segment, escaping anything outside the unreserved set.
fn percent_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_run_body_with_optional_fields() {
        assert_eq!(run_body("hi", None, None, false), r#"{"intent":"hi"}"#);
        assert_eq!(
            run_body("hi", Some("m"), Some("cook"), true),
            r#"{"agent":"cook","intent":"hi","model":"m","stream":true}"#
        );
    }

    #[test]
    fn maps_structured_and_failed_run_errors() {
        let e = api_error(
            401,
            r#"{"error":{"type":"unauthorized","message":"no token"}}"#,
        );
        match e {
            Error::Api {
                status,
                kind,
                message,
            } => {
                assert_eq!(status, 401);
                assert_eq!(kind, "unauthorized");
                assert_eq!(message, "no token");
            }
            _ => panic!("wrong variant"),
        }

        let e = api_error(502, r#"{"status":"failed","error":"provider exploded"}"#);
        match e {
            Error::Api { kind, message, .. } => {
                assert_eq!(kind, "failed");
                assert_eq!(message, "provider exploded");
            }
            _ => panic!("wrong variant"),
        }

        // Non-JSON body still yields an Api error (empty kind/message).
        assert!(matches!(
            api_error(500, "boom"),
            Error::Api { status: 500, .. }
        ));
    }

    #[test]
    fn percent_encodes_reserved() {
        assert_eq!(percent_encode("01HABC-xyz_.~"), "01HABC-xyz_.~");
        assert_eq!(percent_encode("a/b c"), "a%2Fb%20c");
    }
}
