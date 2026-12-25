import React, { useCallback, useEffect, useRef, useState } from "react";
import { Clock, LockKeyhole, RefreshCw, TimerReset } from "lucide-react";
import { scopeLabel } from "./participant-name.js";
import {
  countdown, cutoffPreview, durationMinutes, formatIST, roundPhase,
} from "./round-timer.js";

const labels = {
  start: "Start timer",
  extend: "Extend timer",
  reopen: "Reopen timed round",
  clear: "Clear deadline",
};
const descriptions = {
  start: "Start a round-wide countdown now. Flags and evidence links will be accepted only until the server cutoff.",
  extend: "Add time to the current cutoff for every participant in the configured round.",
  reopen: "Reopen submissions for the configured time. Previously accepted submissions and scores remain intact.",
  clear: "Remove the cutoff and reopen submissions without a deadline. Previously accepted submissions and scores remain intact.",
};

function readRound(data) {
  if (!data || typeof data.scope !== "string" || !data.round ||
      !Number.isSafeInteger(data.round.revision) ||
      typeof data.round.closed !== "boolean" ||
      !Number.isFinite(data.round.serverNow) ||
      !(data.round.deadline === null || Number.isFinite(data.round.deadline))) {
    throw new Error("The timer status is unavailable.");
  }
  return data;
}

function ConfirmTimer({ proposal, now, close, confirm, busy }) {
  const dialog = useRef(null);
  const cancel = useRef(null);
  useEffect(() => {
    dialog.current?.showModal();
    cancel.current?.focus();
  }, []);
  const preview = cutoffPreview(
    proposal.round, proposal.action, proposal.duration, now,
  );
  return (
    <dialog
      ref={dialog}
      className="paper timer-dialog"
      aria-labelledby="timer-confirm-title"
      aria-describedby="timer-confirm-description"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}
    >
      <span className="kicker">Organizer authorization</span>
      <h2 id="timer-confirm-title">{labels[proposal.action]}?</h2>
      <p id="timer-confirm-description">{descriptions[proposal.action]}</p>
      <div className="timer-confirm-meta">
        <span>Configured event</span>
        <strong>{scopeLabel(proposal.scope)}</strong>
        {preview !== null && <>
          <span>{proposal.action === "extend" ? "New cutoff" : "Estimated cutoff if confirmed now"}</span>
          <strong>{formatIST(preview)}</strong>
        </>}
      </div>
      <div className="timer-dialog-actions">
        <button ref={cancel} className="button timer-secondary" onClick={close} disabled={busy}>Cancel</button>
        <button className="primary" onClick={confirm} disabled={busy}>
          {busy ? "Saving…" : labels[proposal.action]}
        </button>
      </div>
    </dialog>
  );
}

export function RoundTimer({ api, role, currentScope, onUnauthorized, refreshKey }) {
  const [status, setStatus] = useState(null);
  const [now, setNow] = useState(0);
  const [hours, setHours] = useState("1");
  const [minutes, setMinutes] = useState("0");
  const [refreshing, setRefreshing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState(null);
  const anchor = useRef(null);
  const sequence = useRef(0);
  const posting = useRef(false);
  const fetching = useRef(false);
  const mounted = useRef(false);

  const clockNow = () => anchor.current ?
    anchor.current.server + (performance.now() - anchor.current.monotonic) : 0;
  function adopt(data) {
    const valid = readRound(data);
    anchor.current = { server: valid.round.serverNow, monotonic: performance.now() };
    setNow(valid.round.serverNow);
    setStatus(valid);
  }
  const refresh = useCallback(async () => {
    if (posting.current || fetching.current) return;
    fetching.current = true;
    const id = ++sequence.current;
    setRefreshing(true);
    try {
      const result = await api("timer");
      if (mounted.current && id === sequence.current) {
        adopt(result);
        setError("");
      }
    } catch (err) {
      if (mounted.current && id === sequence.current) {
        setError(err.message || "Could not refresh timer status.");
        if (err.status === 401) onUnauthorized();
      }
    } finally {
      fetching.current = false;
      if (mounted.current && id === sequence.current) setRefreshing(false);
    }
  }, [api, onUnauthorized]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    function tick() {
      if (anchor.current) setNow(clockNow());
    }
    const clock = setInterval(tick, 1000);
    const poll = setInterval(() => { if (!document.hidden) refresh(); }, 30_000);
    const visible = () => { if (!document.hidden) { tick(); refresh(); } };
    document.addEventListener("visibilitychange", visible);
    return () => {
      mounted.current = false;
      sequence.current++;
      fetching.current = false;
      clearInterval(clock);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (refreshKey) refresh();
  }, [refresh, refreshKey]);

  const round = status?.round;
  const phase = round ? roundPhase(round, now) : "unknown";
  const matchingScope = status?.scope === currentScope;
  const canWrite = role === "admin" && matchingScope && !error && !busy && !refreshing;
  const duration = durationMinutes(hours, minutes);
  const action = phase === "unset" ? "start" : phase === "closed" ? "reopen" : "extend";
  const phaseLabel = phase === "unset" ? "No deadline" : phase === "running" ? "Submissions open" : "Submissions closed";

  function propose(next) {
    if (!canWrite || !round || (next !== "clear" && duration === null)) return;
    setNotice("");
    setProposal({ action: next, duration, round, scope: status.scope });
  }
  async function submit() {
    if (posting.current || !proposal || role !== "admin" || !matchingScope || error || !round) return;
    if (round.revision !== proposal.round.revision ||
        (proposal.action !== "clear" && action !== proposal.action) ||
        (proposal.action === "clear" && phase === "unset")) {
      setProposal(null);
      setError("The round status changed. Refresh the timer before making a new change.");
      return;
    }
    posting.current = true;
    ++sequence.current;
    setBusy(true);
    setRefreshing(false);
    setNotice("");
    setError("");
    try {
      const result = await api("timer", {
        scope: proposal.scope,
        expectedRevision: proposal.round.revision,
        action: proposal.action,
        ...(proposal.action !== "clear" && { durationMinutes: proposal.duration }),
      });
      if (!mounted.current) return;
      adopt(result);
      setNotice(proposal.action === "clear" ? "Deadline cleared. Round submissions are open without a cutoff." :
        "Round timer saved. The server will enforce the displayed cutoff.");
      setProposal(null);
    } catch (err) {
      if (!mounted.current) return;
      setProposal(null);
      if (err.status === 401) onUnauthorized();
      if (err.status === 409) {
        try { adopt(err.data); }
        catch { /* Refresh below if the conflict had no round status. */ }
        setError("The round changed before your request was applied. Refresh to review the current status.");
      } else {
        setError(err.message || "The timer could not be updated. Refresh to verify it.");
      }
    } finally {
      posting.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className="paper section round-timer" aria-labelledby="round-timer-title">
      <div className="section-header">
        <div>
          <span className="kicker">Round control / submission cutoff</span>
          <h2 id="round-timer-title"><Clock size={23} /> Event timer</h2>
        </div>
        <button
          className="button timer-secondary"
          onClick={refresh}
          disabled={busy || refreshing}
          aria-label="Refresh timer"
          title="Refresh timer"
        >
          <RefreshCw className={refreshing ? "spin" : ""} size={17} /> <span>Refresh</span>
        </button>
      </div>
      {!round ? (
        <p className="timer-copy">{refreshing ? "Checking round timer…" : "Timer status unavailable. Refresh before changing it."}</p>
      ) : (
        <>
          <div className="timer-status-grid">
            <div className="timer-reading">
              <span className={"timer-badge " + phase} role="status">
                <i /> {phaseLabel}
              </span>
              <div className="timer-digits" aria-label="Time remaining">
                {round.deadline === null ? "— : — : —" : countdown(round.deadline, now)}
              </div>
              <p className="timer-copy">
                {phase === "unset" ? "No submission cutoff is currently scheduled." :
                  phase === "closed" ? "The submission window has ended." :
                    "Hours : minutes : seconds remaining"}
              </p>
            </div>
            <dl className="timer-facts">
              <div><dt>Configured event</dt><dd>{scopeLabel(status.scope)}</dd></div>
              <div><dt>Authoritative cutoff</dt><dd>{round.deadline === null ? "Not scheduled" : formatIST(round.deadline)}</dd></div>
              <div><dt>Server clock</dt><dd>{formatIST(now)}</dd></div>
            </dl>
          </div>
          {!matchingScope ? (
            <p className="timer-copy timer-disclaimer"><LockKeyhole size={15} /> This timer belongs to the configured event above, not the round you are viewing. Return to the configured event to manage it.</p>
          ) : role !== "admin" ? (
            <p className="timer-copy timer-disclaimer"><LockKeyhole size={15} /> Only administrators can change the submission deadline.</p>
          ) : (
            <div className="timer-controls">
              <div className="timer-form">
                <div className="timer-inputs">
                  <label>Hours
                    <input type="number" min="0" max="168" step="1" inputMode="numeric" value={hours}
                      disabled={busy} onChange={(e) => setHours(e.target.value)} />
                  </label>
                  <label>Minutes
                    <input type="number" min="0" max="59" step="1" inputMode="numeric" value={minutes}
                      disabled={busy} onChange={(e) => setMinutes(e.target.value)} />
                  </label>
                </div>
                <div className="timer-action-group">
                  <button className="primary" disabled={!canWrite || duration === null} onClick={() => propose(action)}>
                    <Clock size={16} /> {labels[action]}
                  </button>
                  {phase !== "unset" && (
                    <button className="button timer-secondary" disabled={!canWrite} onClick={() => propose("clear")}>
                      <TimerReset size={16} /> {labels.clear}
                    </button>
                  )}
                </div>
              </div>
              <p className="timer-copy timer-duration">
                {duration === null ? "Set a whole-number duration from 1 minute to 7 days." :
                  phase === "running" ? "Extension adds this duration to the existing cutoff. " +
                    "New cutoff: " + formatIST(cutoffPreview(round, action, duration, now)) :
                    "Estimated cutoff if confirmed now: " + formatIST(cutoffPreview(round, action, duration, now))}
              </p>
              <p className="timer-copy">Flags and evidence-link submissions close at the deadline. Saved submissions and scores are preserved.</p>
            </div>
          )}
        </>
      )}
      {notice && <p className="timer-notice" role="status">{notice}</p>}
      {error && <p className="timer-error" role="alert">{error}</p>}
      {proposal && <ConfirmTimer proposal={proposal} now={now} busy={busy} close={() => setProposal(null)} confirm={submit} />}
    </section>
  );
}