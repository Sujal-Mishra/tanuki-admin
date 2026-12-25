import React, { useEffect, useMemo, useRef, useState } from "react";
import { participantLabel, matchParticipant, scopeLabel } from "./participant-name.js";
import { createRoot } from "react-dom/client";
import {
  Archive,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  ExternalLink,
  FileText,
  Flag,
  LockKeyhole,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/fraunces/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import {
  catalogForScope, catalogForPlayer,
  criteria,
  caseScore,
  reviewScore,
  stateOf,
} from "../shared/cases.js";
import "./styles.css";
import { RoundTimer } from "./RoundTimer.jsx";
import { StaffAccess } from "./StaffAccess.jsx";
import { ParticipantEnrollment } from "./ParticipantEnrollment.jsx";

const formatNumber = new Intl.NumberFormat("en-IN");
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(value)
    : "—";
const time = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", {
        hour: "numeric",
        minute: "2-digit",
      }).format(value)
    : "—";
const pad = (n) => String(n).padStart(2, "0");
const solvedCount = (player) => player.cases.filter((c) => c.solved).length;
const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase() || "?";
const reviewKey = (player, id) => player.key + ":" + id;
const emptyScores = Object.fromEntries(criteria.map((item) => [item.key, 0]));

async function api(path, body) {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "Unable to complete the request.");
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}
function Brand() {
  return (
    <div className="brand">
      <div>
        <strong>The Midnight Archive</strong>
        <small>CCS / ADMIN</small>
      </div>
    </div>
  );
}
function Login({ onLogin, authMode }) {
  const [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function enter(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(await api("login", { code }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const googleMode=authMode!=="code";
  const reason=new URLSearchParams(window.location.search).get("auth");
  return (
    <main className="login">
      <div className="login-brand">
        <Brand />
      </div>
      <section className="paper login-sheet">
        <span className="kicker">Organizer access</span>
        <h1>Welcome to the archive.</h1>
        <p>{googleMode?"Sign in with an authorized Google account to review the round.":"Enter your administrator access code to review the round."}</p>
        {googleMode?<div className="google-login">
          {reason==="not-authorized"&&<p role="alert" className="error">This Google account is not authorized. Ask the super administrator for access or choose another account.</p>}
          {reason==="google-failed"&&<p role="alert" className="error">Google sign-in could not be verified. Please try again.</p>}
          <a className="primary full" href="/api/auth/google/start">Sign in with Google <ArrowRight size={18}/></a>
        </div>:<form onSubmit={enter}>
          <label htmlFor="code">Access code</label>
          <input
            id="code"
            type="password"
            autoComplete="current-password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            placeholder="Enter your code"
          />
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary full" disabled={busy}>
            {busy ? "Signing in…" : "Enter admin portal"}
            <ArrowRight size={18} />
          </button>
        </form>}
        <span className="login-note">
          <ShieldCheck size={15} /> Authorized organizers only
        </span>
      </section>
    </main>
  );
}
function CaseStatus({ player, record, withLabel = false }) {
  const status =
    (record.id === 6 && player.main < 5) || (record.id >= 7 && !player.labUnlocked) ? "locked" : stateOf(record);
  const label =
    status === "solved"
      ? "Solved"
      : status === "trying"
        ? "In progress"
        : status === "locked"
          ? "Locked"
          : "Not started";
  const Icon =
    status === "solved"
      ? CheckCircle2
      : status === "trying"
        ? CircleDashed
        : status === "locked"
          ? LockKeyhole
          : null;
  return (
    <span className={"case-status " + status} title={label} aria-label={label}>
      {Icon ? <Icon size={17} /> : <span className="status-dash" />}
      {withLabel && <span>{label}</span>}
    </span>
  );
}
function Empty({ title, text }) {
  return (
    <div className="empty">
      <Archive size={24} />
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}
function Summary({ stats }) {
  return (
    <div className="summary paper">
      {stats.map(({ label, value, detail }) => (
        <div className="summary-item" key={label}>
          <small>{label}</small>
          <strong>{value}</strong>
          {detail && <span>{detail}</span>}
        </div>
      ))}
    </div>
  );
}
function exportCsv(players, scope) {
  const expanded = catalogForScope(scope).length === 10;
  const rows = [
    [
      "Participant ID",
      "Name",
      "Main flags solved",
      "Finale solved",
      ...(expanded ? ["Lab unlocked", "Lab flags solved", "Total flags solved"] : []),
      "CTF points",
      "Attempts",
      "Hints",
      "Reports",
    ],
  ];
  for (const p of players)
    rows.push([
      p.id,
      p.name,
      p.main,
      p.finale ? "Yes" : "No",
      ...(expanded ? [p.labUnlocked ? "Yes" : "No",p.labSolved,solvedCount(p)] : []),
      p.score,
      p.attempts,
      p.hints,
      p.reports,
    ]);
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const url = URL.createObjectURL(
    new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "archive-" + scope.replace(":", "-") + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Overview({ data, showParticipants, session, onUnauthorized }) {
  const cases = catalogForScope(data.scope), expanded = cases.length === 10;
  const participants = data.players,
    total = participants.length;
  const flags = participants.reduce((n, p) => n + solvedCount(p), 0),
    attempts = participants.reduce((n, p) => n + p.attempts, 0),
    hints = participants.reduce((n, p) => n + p.hints, 0),
    reports = participants.reduce((n, p) => n + p.reports, 0),
    mainComplete = participants.filter((p) => p.main === 5).length,
    finalComplete = participants.filter((p) => p.finale).length,
    labUnlocked = participants.filter((p) => p.labUnlocked).length,
    completed = participants.filter((p) => solvedCount(p) === cases.length).length,
    noSolves = participants.filter((p) => solvedCount(p) === 0).length;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="kicker light">{scopeLabel(data.scope)}</span>
          <h1>CTF overview</h1>
          <p>All investigations and participant progress at a glance.</p>
        </div>
        <button className="button dark-button" onClick={showParticipants}>
          View participants <ArrowRight size={17} />
        </button>
      </div>
      <RoundTimer api={api} role={session.role} currentScope={data.scope} onUnauthorized={onUnauthorized} refreshKey={data.refreshedAt} />
      <Summary
        stats={[
          { label: "Participants entered", value: formatNumber.format(total) },
          {
            label: "Flags solved",
            value: formatNumber.format(flags),
            detail: total
              ? (flags / total).toFixed(1) + " per participant"
              : "0 per participant",
          },
          { label: "Reports submitted", value: formatNumber.format(reports) },
          {
            label: expanded ? "Lab unlocked" : "All five main cases",
            value: expanded ? labUnlocked : mainComplete,
            detail: expanded ? completed + " completed all 10 cases" : finalComplete + " completed the finale",
          },
        ]}
      />
      <section className="paper section challenge-sheet">
        <div className="section-header">
          <div>
            <span className="kicker">The case register</span>
            <h2>Challenge-wise progress</h2>
          </div>
          <span className="total-note">{total} entrants</span>
        </div>
        <div className="challenge-table">
          <div className="challenge-row table-label">
            <span>Challenge</span>
            <span>Flags solved</span>
            <span>Attempts</span>
            <span>{expanded ? "Hints / actions" : "Hints"}</span>
            <span>Reports</span>
          </div>
          {cases.map((c) => {
            const records = participants.map((p) => p.cases[c.id - 1]);
            const count = records.filter((r) => r.solved).length;
            const possible = c.id >= 7 ? labUnlocked : c.id === 6 ? mainComplete : total;
            return (
              <div className="challenge-row" key={c.id}>
                <div className="challenge-name">
                  <small className="case-number">{pad(c.documentNumber ?? c.id)}</small>
                  <div>
                    <strong>{c.title}</strong>
                    <small>
                      {c.category} · {c.points} pts
                    </small>
                  </div>
                </div>
                <div className="solve-progress">
                  <span>
                    <b>{count}</b> / {possible}
                  </span>
                  <div className="bar">
                    <i
                      style={{
                        width:
                          (possible
                            ? Math.min(100, (count / possible) * 100)
                            : 0) + "%",
                      }}
                    />
                  </div>
                  {c.id >= 6 && <small>Unlocked by {possible}</small>}
                </div>
                <div className="stat-cell">
                  <span className="mobile-label">Attempts</span>
                  {records.reduce((n, r) => n + r.attempts, 0)}
                </div>
                <div className="stat-cell">
                  <span className="mobile-label">{c.actionsLimit ? "Actions" : "Hints"}</span>
                  {c.actionsLimit ? records.reduce((n, r) => n + (r.actionsUsed || 0),0) : records.reduce((n, r) => n + r.hints, 0)}
                </div>
                <div className="stat-cell">
                  <span className="mobile-label">Reports</span>
                  {records.filter((r) => r.reportFiled).length}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="paper section secondary-summary">
        <div>
          <h2>Round statistics</h2>
          <p>Counted across all {cases.length} cases.</p>
        </div>
        <div className="round-metrics">
          <span>
            <b>{attempts}</b> Total attempts
          </span>
          <span>
            <b>{hints}</b> Hints opened
          </span>
          <span>
            <b>{noSolves}</b> Zero solves
          </span>
          <span>
            <b>{finalComplete}</b> Finale solved
          </span>
          {expanded && <span><b>{completed}</b> All ten solved</span>}
          {expanded && <span><b>{participants.reduce((n,p)=>n+p.labSolved,0)}</b> Lab solves</span>}

        </div>
      </section>
    </>
  );
}
const initialFilters = { query: "", filter: "all", sort: "score" };
function ParticipantList({ data, open, filters, setFilters }) {
  const { query, filter, sort } = filters;
  const Q = (query) => setFilters((current) => ({ ...current, query }));
  const F = (filter) => setFilters((current) => ({ ...current, filter }));
  const S = (sort) => setFilters((current) => ({ ...current, sort }));
  const players = useMemo(
    () =>
      data.players
        .filter((p) => {
          const count = solvedCount(p);
          return (
            matchParticipant(p, query) &&
            (filter === "all" ||
              (filter === "zero" && count === 0) ||
              (filter === "some" && count > 0 && count < p.cases.length) ||
              (filter === "main" && p.main === 5) ||
              (filter === "lab" && p.labUnlocked) ||
              (filter === "complete" && count === p.cases.length))
          );
        })
        .sort(
          sort === "name"
            ? (a, b) => participantLabel(a).localeCompare(participantLabel(b))
            : sort === "entry"
              ? (a, b) => (b.entered || 0) - (a.entered || 0)
              : (a, b) => b.score - a.score || participantLabel(a).localeCompare(participantLabel(b)),
        ),
    [data.players, query, filter, sort],
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="kicker light">{scopeLabel(data.scope)}</span>
          <h1>Participants</h1>
          <p>
            Open an investigator’s record to view their answers and notebook.
          </p>
        </div>
        <button
          className="button dark-button"
          onClick={() => exportCsv(players, data.scope)}
        >
          <ArrowDownToLine size={17} /> Export CSV
        </button>
      </div>
      <section className="paper section roster">
        <div className="roster-controls">
          <label className="search">
            <Search size={18} />
            <input
              placeholder="Search name or ID"
              aria-label="Search name or ID"
              value={query}
              onChange={(e) => Q(e.target.value)}
            />
            {query && (
              <button aria-label="Clear search" onClick={() => Q("")}>
                <X size={16} />
              </button>
            )}
          </label>
          <label className="filter">
            <span>Status</span>
            <select value={filter} onChange={(e) => F(e.target.value)}>
              <option value="all">Everyone</option>
              <option value="zero">No flags solved</option>
              <option value="some">In progress</option>
              <option value="main">All main cases solved</option>
              {catalogForScope(data.scope).length === 10 && <option value="lab">Lab unlocked</option>}
              <option value="complete">All cases solved</option>
            </select>
          </label>
          <label className="filter">
            <span>Sort</span>
            <select value={sort} onChange={(e) => S(e.target.value)}>
              <option value="score">Points</option>
              <option value="entry">Recent entry</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
          <span className="count">
            {players.length} / {data.players.length}
          </span>
        </div>
        <div className="desktop-roster table-overflow">
          <table>
            <thead>
              <tr>
                <th>Investigator</th>
                <th>Case progress</th>
                <th>Flags</th>
                <th>Points</th>
                <th>Reports</th>
                <th aria-label="Open record" />
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.key} onClick={() => open(p.key)}>
                  <td>
                    <button
                      className="person"
                      onClick={(e) => {
                        e.stopPropagation();
                        open(p.key);
                      }}
                    >
                      <span className="initials">{initials(participantLabel(p))}</span>
                      <span>
                        <strong><bdi>{participantLabel(p)}</bdi></strong>
                        <small>{p.studentName ? p.name : p.id}</small>
                      </span>
                    </button>
                  </td>
                  <td>
                    <div className="case-marks">
                      {p.cases.map((r) => (
                        <span className="small-case" key={r.id}>
                          <small>{r.id === 6 ? "F" : (r.documentNumber ?? r.id)}</small>
                          <CaseStatus player={p} record={r} />
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <b>{solvedCount(p)}/{p.cases.length}</b>
                  </td>
                  <td className="numeric">{formatNumber.format(p.score)}</td>
                  <td>{p.reports}/{p.cases.length}</td>
                  <td>
                    <ChevronRight size={18} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mobile-roster">
          {players.map((p) => (
            <button
              className="mobile-person"
              key={p.key}
              onClick={() => open(p.key)}
            >
              <div className="person">
                <span className="initials">{initials(participantLabel(p))}</span>
                <span>
                  <strong><bdi>{participantLabel(p)}</bdi></strong>
                  <small>{p.studentName ? p.name : p.id}</small>
                </span>
                <b>{solvedCount(p)}/{p.cases.length}</b>
                <ChevronRight size={17} />
              </div>
              <div className="mobile-meta">
                <span>{formatNumber.format(p.score)} points</span>
                <span>{p.reports}/{p.cases.length} reports</span>
                <span>{p.attempts} attempts</span>
              </div>
              <div className="case-marks">
                {p.cases.map((r) => (
                  <span className="small-case" key={r.id}>
                    <small>{r.id === 6 ? "F" : (r.documentNumber ?? r.id)}</small>
                    <CaseStatus player={p} record={r} />
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>
        {!players.length && (
          <Empty
            title="No matching participants"
            text="Try another name or status."
          />
        )}
        <div className="roster-footer">
          <span>
            <CheckCircle2 size={16} /> Solved
          </span>
          <span>
            <CircleDashed size={16} /> In progress
          </span>
          <span>
            <LockKeyhole size={15} /> Locked case
          </span>
          <span>— Not started</span>
        </div>
      </section>
    </>
  );
}
function FlagHistory({ record, detail }) {
  const submissions = detail?.submissions || [];
  const latest = submissions.at(-1);
  if (!latest)
    return (
      <div className="quiet">
        <p>
          {record.attempts
            ? "Answer text was not saved for these earlier attempts. The attempt count and verification result are available."
            : "No flag submitted yet."}
        </p>
      </div>
    );
  const older = submissions.slice(0, -1).reverse();
  return (
    <>
      <div className={"answer " + (latest.correct ? "correct" : "incorrect")}>
        <div>
          <small>{latest.proofRecorded ? "Latest server-validated submission" : "Latest submitted flag"}</small>
          <code>{latest.proofRecorded ? "Proof recorded (contents private)" : latest.value}</code>
        </div>
        <span>
          {latest.correct ? <CheckCircle2 size={17} /> : <X size={17} />}{" "}
          {latest.correct ? "Correct" : "Incorrect"}
        </span>
      </div>
      <div className="answer-time">{date(latest.at)}</div>
      {older.length > 0 && (
        <details className="older">
          <summary>
            {older.length} earlier {older.length === 1 ? "attempt" : "attempts"}
          </summary>
          {older.map((item, index) => (
            <div className="history-row" key={String(item.at) + ":" + index}>
              <code>{item.proofRecorded ? "Proof recorded" : item.value}</code>
              <span
                className={item.correct ? "text-correct" : "text-incorrect"}
              >
                {item.correct ? "Correct" : "Incorrect"}
              </span>
              <small>{date(item.at)}</small>
            </div>
          ))}
        </details>
      )}
      {record.attempts > submissions.length && (
        <p className="fine">
          {record.attempts - submissions.length} earlier{" "}
          {record.attempts - submissions.length === 1
            ? "attempt has"
            : "attempts have"}{" "}
          no saved answer text.
        </p>
      )}
    </>
  );
}
function Evaluation({ review, save, readOnly=false }) {
  const [scores, S] = useState(review?.scores || emptyScores),
    [notes, N] = useState(review?.notes || ""),
    [viva, V] = useState(review?.viva || ""),
    [state, T] = useState(review?.status || "pending"),
    [follow, F] = useState(!!review?.followUp),
    [busy, B] = useState(false),
    [message, M] = useState("");
  async function submit(e) {
    e.preventDefault();
    B(true);
    M("");
    try {
      await save({ scores, notes, viva, status: state, followUp: follow });
      M("Evaluation saved.");
    } catch (err) {
      M(err.message);
    } finally {
      B(false);
    }
  }
  return (
    <details className="evaluation">
      <summary>
        Evaluator notes and grade{" "}
        {review && <span>{reviewScore(review)}/100</span>}
      </summary>
      {readOnly&&<p className="fine">Historical evaluation · read only</p>}
      <form onSubmit={submit}>
        <fieldset className="evaluation-fields" disabled={readOnly}>
        <div className="rubric">
          {criteria.map((item) => (
            <label key={item.key}>
              <span>{item.label}</span>
              <div>
                <input
                  type="number"
                  min="0"
                  max={item.max}
                  step="1"
                  value={scores[item.key]}
                  required
                  aria-label={item.label + " score"}
                  onChange={(e) =>
                    S({
                      ...scores,
                      [item.key]:
                        e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                />
                <small>/ {item.max}</small>
              </div>
            </label>
          ))}
        </div>
        <label>
          Reviewer observations
          <textarea
            rows={3}
            maxLength={4000}
            value={notes}
            onChange={(e) => N(e.target.value)}
          />
        </label>
        <label>
          Viva observations
          <textarea
            rows={3}
            maxLength={4000}
            value={viva}
            onChange={(e) => V(e.target.value)}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => F(e.target.checked)}
          />{" "}
          Manual follow-up required
        </label>
        <div className="evaluation-actions">
          <select
            aria-label="Review status"
            value={state}
            onChange={(e) => T(e.target.value)}
          >
            <option value="pending">Pending</option>
            <option value="in_review">In review</option>
            <option value="reviewed">Reviewed</option>
          </select>
          {!readOnly&&<button className="primary" disabled={busy}>
            {busy ? "Saving…" : "Save evaluation"} <Check size={16} />
          </button>}
        </div>
        </fieldset>
        {message && (
          <p role="status" className="fine">
            {message}
          </p>
        )}
      </form>
    </details>
  );
}
function Participant({
  player,
  details,
  detailError,
  retry,
  reviews,
  onBack,
  saveReview, readOnly,
}) {
  const [current, setCurrent] = useState(
    () =>
      player.cases.find((c) => c.solved || c.attempts || c.reportFiled)?.id ||
      1,
  );
  const cases = catalogForPlayer(player);
  const record = player.cases[current - 1],
    c = cases[current - 1],
    detail = details?.find((item) => item.id === current),
    review = reviews[reviewKey(player, current)];
  return (
    <>
      <button className="back-dark" onClick={onBack}>
        <ArrowLeft size={17} /> All participants
      </button>
      <div className="page-heading participant-heading">
        <div>
          <span className="kicker light">
            Investigator record / {player.id}
          </span>
          <h1><bdi>{participantLabel(player)}</bdi></h1>
          {player.studentName && <p>Call sign: {player.name}</p>}
          <p>Entered {date(player.entered)}</p>
        </div>
        <span className="profile-status">{player.status}</span>
      </div>
      <Summary
        stats={[
          {
            label: "Flags solved",
            value: solvedCount(player) + "/" + player.cases.length,
            detail:
              player.main +
              "/5 main · " +
              (player.labUnlocked ? "Lab " + player.labSolved + "/4" : player.finale
                ? "Finale solved"
                : player.main === 5
                  ? "Finale unlocked"
                  : "Finale locked"),
          },
          { label: "CTF points", value: formatNumber.format(player.score) },
          {
            label: "Flag attempts",
            value: player.attempts,
            detail: player.hints + " hints opened",
          },
          { label: "Reports submitted", value: player.reports + "/" + player.cases.length },
        ]}
      />
      <section className="paper participant-sheet">
        <nav className="case-nav" aria-label="Investigation cases">
          <h2>Case files</h2>
          {cases.map((item) => (
            <button
              className={"case-tab " + (current === item.id ? "active" : "")}
              key={item.id}
              onClick={() => setCurrent(item.id)}
              aria-current={current === item.id ? "page" : undefined}
            >
              <span className="case-number">{pad(item.documentNumber ?? item.id)}</span>
              <span>
                <strong>{item.title}</strong>
                <small>
                  {player.cases[item.id - 1].attempts}{" "}
                  {player.cases[item.id - 1].attempts === 1
                    ? "attempt"
                    : "attempts"}
                </small>
              </span>
              <CaseStatus player={player} record={player.cases[item.id - 1]} />
            </button>
          ))}
        </nav>
        <article className="case-content">
          <div className="case-header">
            <div>
              <span className="kicker">
                Case {pad(c.documentNumber ?? c.id)} / {c.category}
              </span>
              <h2>{c.title}</h2>
            </div>
            <CaseStatus withLabel player={player} record={record} />
          </div>
          <div className="case-meta">
            <span>
              <b>{caseScore(record, cases)}</b> / {c.points} pts
            </span>
            <span>
              {record.attempts} {record.attempts === 1 ? "attempt" : "attempts"}
            </span>
            <span>
              {record.actionsLimit ? record.actionsUsed + "/" + record.actionsLimit + " actions" : record.hints + (record.hints === 1 ? " hint" : " hints")}
            </span>
            {record.solvedAt && <span>Solved {date(record.solvedAt)}</span>}
          </div>
          {record.instanceId && <div className="assigned-admin"><strong>Assigned incident</strong> <code>{record.instanceId}</code>{record.retiredInstances > 0 && <span>{record.retiredInstances} retired incident(s)</span>}</div>}
          {detailError ? (
            <div className="quiet">
              <p role="alert">{detailError}</p>
              <button className="text-button" onClick={retry}>
                Retry
              </button>
            </div>
          ) : !details ? (
            <div className="quiet">
              Loading submitted answers and saved notebook…
            </div>
          ) : (
            <>
              <section className="case-section">
                <h3>
                  <Flag size={18} /> Flag submissions
                </h3>
                <FlagHistory record={record} detail={detail} />
              </section>
              <section className="case-section">
                <h3>
                  <BookOpen size={18} /> Notebook
                </h3>
                {detail?.notes ? (
                  <pre className="notebook">{detail.notes}</pre>
                ) : (
                  <div className="quiet">
                    No saved notebook entries for this case.
                  </div>
                )}
              </section>
            </>
          )}
          <section className="case-section">
            <h3>
              <FileText size={18} /> Submitted write-up
            </h3>
            {record.reportUrl ? (
              <a
                className="primary report-link"
                href={record.reportUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open Google Doc <ExternalLink size={16} />
              </a>
            ) : (
              <div className="quiet">
                {record.reportFiled
                  ? "Submitted link unavailable or invalid."
                  : "No report submitted."}
              </div>
            )}
            {record.filedAt && (
              <p className="fine">Submitted {date(record.filedAt)}</p>
            )}
          </section>
          {record.reportFiled && (
            <Evaluation
              key={player.key + ":" + current}
              review={review}
              readOnly={readOnly}
              save={(body) => saveReview(current, body)}
            />
          )}
        </article>
      </section>
    </>
  );
}
function Workspace({ onLogout, session }) {
  const [scope, setScope] = useState(""),
    [data, setData] = useState(null),
    [loading, L] = useState(true),
    [error, E] = useState(""),
    [page, P] = useState("overview"),
    [filters, setFilters] = useState(initialFilters),
    [selected, select] = useState(null),
    [details, D] = useState(null),
    [detailError, DE] = useState(""),
    [detailRetry, DR] = useState(0);
  const request = useRef(0),
    detailRequest = useRef(0);
  const view =
    data?.source === "live" && (!scope || scope === data.scope) ? data : null;
  const player = view?.players.find((p) => p.key === selected);
  const reviews = useMemo(
    () =>
      Object.fromEntries(
        (view?.reviews || []).map((r) => [r.participant + ":" + r.caseId, r]),
      ),
    [view?.reviews],
  );
  async function refresh(manual = false) {
    const id = ++request.current;
    if (manual || !data) L(true);
    E("");
    try {
      const response = await api(
        "snapshot?source=live" +
          (scope ? "&scope=" + encodeURIComponent(scope) : ""),
      );
      if (id === request.current) {
        setData(response);
        if (!scope) setScope(response.scope);
      }
    } catch (err) {
      if (id === request.current) {
        E(err.message);
        if (err.status === 401) onLogout();
      }
    } finally {
      if (id === request.current) L(false);
    }
  }
  useEffect(() => {
    refresh(true);
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [scope]);
  useEffect(() => {
    if (!player || !view) return;
    const id = ++detailRequest.current;
    DE("");
    api(
      "participant?source=live&scope=" +
        encodeURIComponent(view.scope) +
        "&key=" +
        encodeURIComponent(player.key),
    )
      .then((r) => {
        if (id === detailRequest.current) D(r.details);
      })
      .catch((err) => {
        if (id === detailRequest.current) DE(err.message);
      });
    return () => {
      detailRequest.current++;
    };
  }, [view?.scope, player?.key, view?.refreshedAt, detailRetry]);
  function navigate(next) {
    P(next);
    select(null);
    D(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function open(key) {
    if (session.role === "observer") {
      E(
        "Observer access includes participant progress. Private notebook and answer details require reviewer access.",
      );
      return;
    }
    D(null);
    DE("");
    select(key);
    P("participant");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function changeScope(next) {
    request.current++;
    setData(null);
    setScope(next);
    setFilters(initialFilters);
    navigate("overview");
  }
  async function saveReview(caseId, body) {
    const result = await api("reviews", {
      ...body,
      source: "live",
      scope: view.scope,
      key: player.key,
      caseId,
    });
    setData((current) =>
      current?.scope === view.scope && current.source === "live"
        ? {
            ...current,
            reviews: [
              ...current.reviews.filter(
                (r) =>
                  !(
                    r.participant === result.review.participant &&
                    r.caseId === result.review.caseId
                  ),
              ),
              result.review,
            ],
          }
        : current,
    );
  }
  async function logout() {
    try {
      await api("logout", {});
      onLogout();
    } catch (err) {
      E(err.message);
    }
  }
  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="header">
        <div className="header-inner">
          <Brand />
          <nav aria-label="Admin navigation">
            <button
              className={page === "overview" ? "active" : ""}
              onClick={() => navigate("overview")}
            >
              Overview
            </button>
            <button
              className={["participants","participant"].includes(page) ? "active" : ""}
              onClick={() => navigate("participants")}
            >
              Participants
            </button>
            {session.role==="superadmin"&&<button className={page==="enrollment"?"active":""} onClick={()=>navigate("enrollment")}>Enrollment</button>}
            {session.role==="superadmin"&&<button className={page==="staff"?"active":""} onClick={()=>navigate("staff")}>Admin access</button>}
          </nav>
          <div className="header-tools">
            {view && view.scopes.length > 1 && (
              <select
                className="round-select"
                aria-label="Event round"
                value={view.scope}
                onChange={(e) => changeScope(e.target.value)}
              >
                {view.scopes.map((item) => (
                  <option key={item.scope} value={item.scope}>
                    {scopeLabel(item.scope)}
                  </option>
                ))}
              </select>
            )}
            <button
              title={
                view
                  ? "Refresh data · Updated " + time(view.refreshedAt)
                  : "Refresh data"
              }
              aria-label="Refresh data"
              className="icon-button"
              disabled={loading}
              onClick={() => refresh(true)}
            >
              <RefreshCw className={loading ? "spin" : ""} size={19} />
            </button>
            <button
              title="Sign out"
              aria-label="Sign out"
              className="icon-button"
              onClick={logout}
            >
              <LogOut size={19} />
            </button>
          </div>
        </div>
      </header>
      <main id="main">
        {error && (
          <div className="error-banner" role="alert">
            {error} <button onClick={() => refresh(true)}>Retry</button>
          </div>
        )}
        {page==="enrollment"&&session.role==="superadmin"?<ParticipantEnrollment api={api} onUnauthorized={onLogout}/>:page==="staff"&&session.role==="superadmin"?<StaffAccess api={api} onUnauthorized={onLogout}/>:!view ? (
          <div className="paper section">
            <Empty
              title={loading ? "Opening the register…" : "Event unavailable"}
              text={
                loading
                  ? "Reading participant progress."
                  : "Refresh the page to try again."
              }
            />
          </div>
        ) : page === "overview" ? (
          <Overview
            data={view}
            showParticipants={() => navigate("participants")}
            session={session}
            onUnauthorized={onLogout}
          />
        ) : page === "participant" && player ? (
          <Participant
            key={player.key}
            player={player}
            details={details}
            detailError={detailError}
            retry={() => DR(detailRetry + 1)}
            reviews={reviews}
            onBack={() => navigate("participants")}
            saveReview={saveReview}
            readOnly={session.auth==="google"&&view.scope!==view.activeScope}
          />
        ) : (
          <ParticipantList
            data={view}
            open={open}
            filters={filters}
            setFilters={setFilters}
          />
        )}
        <footer>
          CCS / The Midnight Archive{" "}
          <span>
            {session.hosted
              ? session.name + " · Organizer access"
              : "Organizer access · Local preview"}
          </span>
        </footer>
      </main>
    </div>
  );
}
function App() {
  const [auth, A] = useState(null);
  useEffect(() => {
    api("session")
      .then((r) => A(r))
      .catch(() => A({ authenticated: false, auth: "google" }));
  }, []);
  return auth === null ? (
    <div className="boot">
      <Brand />
      <p>Opening the archive…</p>
    </div>
  ) : auth.authenticated ? (
    <Workspace session={auth} onLogout={() => A({ authenticated: false, auth: auth.auth })} />
  ) : (
    <Login onLogin={A} authMode={auth.auth}/>
  );
}
createRoot(document.getElementById("root")).render(<App />);
