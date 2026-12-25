import React, { useCallback, useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { scopeLabel } from "./participant-name.js";
import { deadlineFromIST, fieldsFromDeadline, deadlineError, formatIST } from "./round-timer.js";

function readRound(data) {
  if (!data || typeof data.scope !== "string" || !data.round ||
      !Number.isSafeInteger(data.round.revision) ||
      typeof data.round.closed !== "boolean" ||
      !Number.isFinite(data.round.serverNow) ||
      !(data.round.deadline === null || Number.isFinite(data.round.deadline))) {
    throw new Error("Deadline status unavailable.");
  }
  return data;
}

function ConfirmClear({ close, confirm, busy, stamp, scope }) {
  const dialog = useRef(null);
  const cancel = useRef(null);
  useEffect(() => {
    dialog.current?.showModal();
    cancel.current?.focus();
  }, []);
  return (
    <dialog ref={dialog} className="paper timer-dialog" aria-labelledby="timer-confirm-title"
      aria-describedby="timer-confirm-description"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <h2 id="timer-confirm-title">{stamp ? "Set submission deadline?" : "Clear deadline?"}</h2>
      <p id="timer-confirm-description">{stamp ? `All flags, write-ups and experiments for ${scopeLabel(scope)} will close at ${formatIST(stamp)}.` : "Submissions will reopen without a cutoff."}</p>
      <div className="timer-dialog-actions">
        <button ref={cancel} className="button timer-secondary" onClick={close} disabled={busy}>Cancel</button>
        <button className="primary" onClick={confirm} disabled={busy}>{busy ? "Saving…" : stamp ? "Set deadline" : "Clear deadline"}</button>
      </div>
    </dialog>
  );
}

export function RoundTimer({ api, role, currentScope, onUnauthorized, refreshKey }) {
  const [status, setStatus] = useState(null);
  const [now, setNow] = useState(0);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [dirty, setDirty] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [clearRevision, setClearRevision] = useState(null);
  const [proposal, setProposal] = useState(null);
  const anchor = useRef(null);
  const latest = useRef(null);
  const sequence = useRef(0);
  const posting = useRef(false);
  const fetching = useRef(false);
  const mounted = useRef(false);

  const clockNow = () => anchor.current ?
    anchor.current.server + (performance.now() - anchor.current.monotonic) : 0;
  function adopt(data, reset = false) {
    const valid = readRound(data);
    const old = latest.current;
    const changed = old && (old.scope !== valid.scope || old.round.revision !== valid.round.revision ||
      old.round.deadline !== valid.round.deadline);
    anchor.current = { server: valid.round.serverNow, monotonic: performance.now() };
    latest.current = valid;
    setNow(valid.round.serverNow);
    setStatus(valid);
    if (!old || changed || reset) {
      const fields = fieldsFromDeadline(valid.round.deadline);
      setDate(fields.date);
      setTime(fields.time);
      setDirty(false);
      if (changed && !reset) {
        setClearRevision(null);
        setProposal(null);
        setNotice("Deadline changed. Review the new value before saving.");
      }
    }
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
        setError(err.message || "Deadline status unavailable.");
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
    const tick = () => { if (anchor.current) setNow(clockNow()); };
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
  useEffect(() => { if (refreshKey) refresh(); }, [refresh, refreshKey]);

  const round = status?.round;
  const matchingScope = status?.scope === currentScope;
  const canWrite = ["admin","superadmin"].includes(role) && matchingScope && !busy && !refreshing && !error;
  const stamp = deadlineFromIST(date, time);
  const invalid = deadlineError(stamp, now);

  async function submit(action) {
    if (posting.current || !canWrite || !round) return;
    if (action === "set_deadline" && (!proposal || proposal.revision !== round.revision ||
        proposal.scope !== status.scope || proposal.stamp !== stamp ||
        !dirty || deadlineError(stamp, clockNow()))) {
      setProposal(null); return;
    }
    if (action === "clear" && (clearRevision !== round.revision || round.deadline === null)) {
      setClearRevision(null);
      setError("Deadline changed. Please wait for the next update.");
      return;
    }
    posting.current = true;
    ++sequence.current;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await api("timer", {
        scope: status.scope,
        expectedRevision: round.revision,
        action,
        ...(action === "set_deadline" && { deadline: stamp }),
      });
      if (!mounted.current) return;
      adopt(result, true);
      setNotice(action === "clear" ? "Deadline cleared." : "Deadline saved.");
      setClearRevision(null);
      setProposal(null);
    } catch (err) {
      if (!mounted.current) return;
      setClearRevision(null);
      setProposal(null);
      if (err.status === 401) onUnauthorized();
      if (err.status === 409) {
        try { adopt(err.data, true); }
        catch { /* Next automatic refresh recovers an incomplete conflict reply. */ }
        setError("Deadline changed. Please wait for the next update and select again.");
      } else {
        setError(err.message || "Could not save the deadline. Please wait for the next update.");
      }
    } finally {
      posting.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function edit(setter, value) {
    setter(value);
    setDirty(true);
    setNotice("");
  }

  return (
    <section className="paper section round-timer" aria-labelledby="round-timer-title">
      <h2 id="round-timer-title"><Clock size={20} /> Submission deadline</h2>
      {!round ? (
        <p className="timer-copy">{refreshing ? "Loading deadline…" : "Deadline unavailable."}</p>
      ) : <>
        <p className="timer-current" role="status">
          {round.deadline === null ? "No deadline set" : formatIST(round.deadline)}
          <span className="timer-copy"> · {round.deadline !== null && (round.closed || now>=round.deadline) ? "Submissions closed" : "Submissions open"}</span>
        </p>
        {!matchingScope ? (
          <p className="timer-copy">Historical round selected. The editable deadline belongs to {scopeLabel(status.scope)}.</p>
        ) : ["admin","superadmin"].includes(role) && (
          <>
            <form className="timer-form" onSubmit={(event) => { event.preventDefault(); if (canWrite && dirty && !invalid) setProposal({stamp,revision:round.revision,scope:status.scope}); }}>
              <label>Date (IST)
                <input type="date" value={date} required disabled={busy}
                  onChange={(event) => edit(setDate, event.target.value)} />
              </label>
              <label>Time (IST)
                <input type="time" step="60" value={time} required disabled={busy}
                  onChange={(event) => edit(setTime, event.target.value)} />
              </label>
              <button className="primary" type="submit" disabled={!canWrite || !dirty || !!invalid}>
                {busy ? "Saving…" : "Save deadline"}
              </button>
              {round.deadline !== null && (
                <button type="button" className="timer-clear" disabled={!canWrite}
                  onClick={() => setClearRevision(round.revision)}>Clear</button>
              )}
            </form>
            {dirty && invalid && <p className="timer-copy timer-validation">{invalid}</p>}
          </>
        )}
      </>}
      {matchingScope && <p className="timer-copy">One server-side deadline applies to all cases in this round, including the lab (if available).</p>}
      {notice && <p className="timer-copy timer-notice" role="status">{notice}</p>}
      {error && <p className="timer-copy timer-error" role="alert">{error}</p>}
      {proposal && <ConfirmClear stamp={proposal.stamp} scope={proposal.scope} busy={busy} close={() => setProposal(null)} confirm={() => submit("set_deadline")} />}
      {clearRevision !== null && <ConfirmClear busy={busy} close={() => setClearRevision(null)} confirm={() => submit("clear")} />}
    </section>
  );
}