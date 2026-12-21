import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Archive,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  ClipboardCheck,
  Clock3,
  Database,
  ExternalLink,
  FileText,
  Fingerprint,
  Flag,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  ShieldCheck,
  Trophy,
  UsersRound,
  X,
  AlertCircle,
  ChartNoAxesColumn,
  SlidersHorizontal,
} from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/fraunces/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import {
  cases,
  criteria,
  caseScore,
  reviewScore,
  stateOf,
} from "../shared/cases.js";
import "./styles.css";

const routes = [
  { id: "overview", name: "Overview", icon: LayoutDashboard },
  { id: "participants", name: "Participants", icon: UsersRound },
  { id: "submissions", name: "Submissions", icon: ClipboardCheck },
  { id: "leaderboard", name: "Leaderboard", icon: Trophy },
];
const reviewLabels = {
  pending: "Pending",
  in_review: "In review",
  reviewed: "Reviewed",
};
const emptyScores = Object.fromEntries(criteria.map((c) => [c.key, 0]));
const number = new Intl.NumberFormat("en-IN");
const dateTime = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(value)
    : "—";
const timeOnly = (value) =>
  value
    ? new Intl.DateTimeFormat("en-IN", {
        hour: "numeric",
        minute: "2-digit",
      }).format(value)
    : "—";
const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";
const scopeName = (scope) =>
  scope
    ?.split(":")[0]
    ?.replace(/[-_]/g, " ")
    .replace(/^./, (c) => c.toUpperCase()) || "Round";
const reviewKey = (key, id) => key + ":" + id;
const fmtPct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const latestSolve = (p) => Math.max(0, ...p.cases.map((c) => c.solvedAt || 0));
const rankSort = (a, b) =>
  b.score - a.score ||
  latestSolve(a) - latestSolve(b) ||
  a.name.localeCompare(b.name);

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
    const error = new Error(data.error || "Unable to complete this request.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <Archive size={23} />
      </div>
      <div>
        <strong>
          TANUKI<span>.</span>
        </strong>
        <small>ADMIN CONSOLE</small>
      </div>
    </div>
  );
}
function Login({ onLogin }) {
  const [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("login", { code });
      onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <div className="login-left">
        <Brand />
        <div className="login-message">
          <span className="eyebrow">
            <span className="status-dot" /> THE MIDNIGHT ARCHIVE
          </span>
          <h1>
            Oversee the
            <br />
            night shift<span>.</span>
          </h1>
          <p>
            One secure place to monitor investigations, review evidence and
            evaluate every participant.
          </p>
          <div className="login-rule" />
          <div className="login-points">
            <span>
              <UsersRound /> Participant progress
            </span>
            <span>
              <ClipboardCheck /> Evidence review
            </span>
            <span>
              <ShieldCheck /> Organizer access
            </span>
          </div>
        </div>
        <small className="login-footer">TANUKI / PRIVATE ADMINISTRATION</small>
      </div>
      <div className="login-right">
        <section className="login-card">
          <span className="lock-icon">
            <LockKeyhole />
          </span>
          <h2>Administrator access</h2>
          <p>Enter your private organizer access code.</p>
          <form onSubmit={submit}>
            <label htmlFor="access-code">Access code</label>
            <input
              id="access-code"
              type="password"
              autoComplete="current-password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              placeholder="Enter access code"
            />
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="button primary full" disabled={busy}>
              {busy ? "Signing in…" : "Enter admin portal"}
              <ArrowRight />
            </button>
          </form>
          <div className="login-note">
            <ShieldCheck /> Private dashboard · Authorized organizers only
          </div>
        </section>
      </div>
    </main>
  );
}
function Badge({ status }) {
  const tone = [
    "Main complete",
    "Finale complete",
    "Reviewed",
    "reviewed",
  ].includes(status)
    ? "green"
    : ["In progress", "In review", "in_review"].includes(status)
      ? "amber"
      : "neutral";
  return (
    <span className={"badge " + tone}>
      <span />
      {reviewLabels[status] || status}
    </span>
  );
}
function Avatar({ player }) {
  const hue = [...player.name].reduce((n, c) => n + c.charCodeAt(0), 0) % 5;
  return <div className={"avatar avatar-" + hue}>{initials(player.name)}</div>;
}
function CaseMark({ record, locked = false }) {
  const state = locked ? "locked" : stateOf(record);
  const label = locked
    ? "Locked"
    : state === "solved"
      ? "Solved"
      : state === "trying"
        ? "In progress"
        : "Not started";
  const Icon =
    state === "solved"
      ? Check
      : state === "trying"
        ? CircleDashed
        : state === "locked"
          ? LockKeyhole
          : null;
  return (
    <span className={"case-mark " + state} title={label} aria-label={label}>
      {Icon ? <Icon size={16} /> : <span className="tiny-dash" />}
    </span>
  );
}
function Empty({
  icon: Icon = FileText,
  title = "Nothing to show",
  text = "There are no records matching this view.",
  action,
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon />
      </div>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}
function Metric({ icon: Icon, label, value, detail, tone, action }) {
  return (
    <button className={"metric " + tone} onClick={action}>
      <div className="metric-top">
        <span>{label}</span>
        <span className="metric-icon">
          <Icon />
        </span>
      </div>
      <div className="metric-value">{number.format(value)}</div>
      <div className="metric-foot">
        {detail}
        <ArrowUpRight size={15} />
      </div>
    </button>
  );
}
function Header({ title, subtitle, children }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}
function CardTitle({ title, subtitle, children }) {
  return (
    <div className="card-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
function MobileParticipants({ players, onSelect, startRank = 1, reviews }) {
  return (
    <div className="mobile-records">
      {players.map((player, index) => {
        const graded =
          reviews &&
          Object.values(reviews).filter(
            (item) =>
              item.participant === player.key && item.status === "reviewed",
          );
        return (
          <button
            className="mobile-record"
            key={player.key}
            onClick={() => onSelect(player.key)}
          >
            <div className="mobile-record-head">
              {reviews && (
                <span className="mono muted">
                  {String(startRank + index).padStart(2, "0")}
                </span>
              )}
              <Avatar player={player} />
              <span className="mobile-person">
                <strong>{player.name}</strong>
                <small>{player.id}</small>
              </span>
              <span className="mobile-points">
                {number.format(player.score)} <small>pts</small>
              </span>
              <ChevronRight size={17} />
            </div>
            <div className="mobile-case-row">
              {player.cases.map((record) => (
                <div key={record.id}>
                  <small>{record.id === 6 ? "F" : record.id}</small>
                  <CaseMark
                    record={record}
                    locked={record.id === 6 && player.main < 5}
                  />
                </div>
              ))}
            </div>
            <div className="mobile-record-foot">
              <Badge status={player.status} />
              <span>
                {player.reports}/6 reports
                {graded?.length
                  ? " · " +
                    Math.round(
                      graded.reduce((sum, item) => sum + reviewScore(item), 0) /
                        graded.length,
                    ) +
                    "/100 review"
                  : ""}
              </span>
            </div>
          </button>
        );
      })}
      {!players.length && (
        <Empty
          icon={UsersRound}
          title="No investigators here yet"
          text="Try changing your search or filters."
        />
      )}
    </div>
  );
}
function ParticipantsTable({
  players,
  onSelect,
  compact = false,
  startRank = 1,
}) {
  return (
    <>
      <div className="table-wrap desktop-records">
        <table className="data-table participants-table">
          <thead>
            <tr>
              {!compact && <th className="rank-col">#</th>}
              <th>Investigator</th>
              {cases.map((c) => (
                <th className="case-col" key={c.id} title={c.title}>
                  {c.id === 6 ? "Final" : String(c.id).padStart(2, "0")}
                </th>
              ))}
              <th className="numeric">Points</th>
              <th className="numeric">Reports</th>
              <th>Status</th>
              <th aria-label="Details" />
            </tr>
          </thead>
          <tbody>
            {players.map((p, i) => (
              <tr key={p.key} onClick={() => onSelect(p.key)}>
                {!compact && (
                  <td className="rank-col muted">{startRank + i}</td>
                )}
                <td>
                  <button
                    className="person"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(p.key);
                    }}
                  >
                    <Avatar player={p} />
                    <span>
                      <strong>{p.name}</strong>
                      <small>{p.id}</small>
                    </span>
                  </button>
                </td>
                {p.cases.map((c) => (
                  <td className="case-col" key={c.id}>
                    <CaseMark record={c} locked={c.id === 6 && p.main < 5} />
                  </td>
                ))}
                <td className="numeric strong points">
                  {number.format(p.score)}
                </td>
                <td className="numeric muted">
                  {p.reports}
                  <span className="dim">/6</span>
                </td>
                <td>
                  <Badge status={p.status} />
                </td>
                <td className="chevron-cell">
                  <ChevronRight size={18} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!players.length && (
          <Empty
            icon={UsersRound}
            title="No investigators here yet"
            text="Try changing your search or filters."
          />
        )}
      </div>
      <MobileParticipants
        players={players}
        onSelect={onSelect}
        startRank={startRank}
      />
    </>
  );
}
function exportCsv(players, scope, reviews) {
  const rows = [
    [
      "ID",
      "Name",
      "Main solved",
      "Finale solved",
      "CTF points",
      "Attempts",
      "Hints used",
      "Reports filed",
      "Reviewed reports",
      "Average review score",
    ],
  ];
  for (const p of players) {
    const graded = reviews.filter(
      (r) => r.participant === p.key && r.status === "reviewed",
    );
    rows.push([
      p.id,
      p.name,
      p.main,
      p.finale ? "Yes" : "No",
      p.score,
      p.attempts,
      p.hints,
      p.reports,
      graded.length,
      graded.length
        ? Math.round(
            graded.reduce((n, r) => n + reviewScore(r), 0) / graded.length,
          )
        : "",
    ]);
  }
  const cell = (value) => {
    let s = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const url = URL.createObjectURL(
    new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "tanuki-" + scope.replace(":", "-") + "-participants.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function CasePerformance({ players, onCase }) {
  const [metric, setMetric] = useState("solves");
  return (
    <section className="card performance-card">
      <CardTitle
        title="Case performance"
        subtitle="Progress across the six investigations"
      >
        <div className="seg compact">
          <button
            className={metric === "solves" ? "active" : ""}
            onClick={() => setMetric("solves")}
          >
            Solves
          </button>
          <button
            className={metric === "reports" ? "active" : ""}
            onClick={() => setMetric("reports")}
          >
            Reports
          </button>
        </div>
      </CardTitle>
      <div className="chart-list">
        {cases.map((c) => {
          const count = players.filter((p) =>
            metric === "solves"
              ? p.cases[c.id - 1].solved
              : p.cases[c.id - 1].reportFiled,
          ).length;
          const pct = fmtPct(count, players.length);
          return (
            <button
              className="chart-row"
              key={c.id}
              onClick={() => onCase(c.id)}
              title={c.title + " · " + count + " of " + players.length}
            >
              <span className="chart-case">
                <small>{String(c.id).padStart(2, "0")}</small>
                <strong>{c.short}</strong>
                {c.id === 6 && <LockKeyhole size={13} />}
              </span>
              <div className="bar-track">
                <div
                  className={"bar-fill " + (c.id === 6 ? "finale-bar" : "")}
                  style={{ width: pct + "%" }}
                />
              </div>
              <span className="chart-value">
                {pct}%
                <small>
                  {count}/{players.length}
                </small>
              </span>
            </button>
          );
        })}
      </div>
      <div className="card-footer">
        <span>
          <span className="legend-dot" />
          {metric === "solves" ? "Correct flag submitted" : "Report submitted"}
        </span>
        <span>All entered participants</span>
      </div>
    </section>
  );
}
function ReviewQueue({ reports, reviews, onOpen, onAll }) {
  const completed = reports.filter(
    (r) => reviews[reviewKey(r.player.key, r.record.id)]?.status === "reviewed",
  ).length;
  const pending = reports.length - completed;
  const inReview = reports.filter(
    (r) =>
      reviews[reviewKey(r.player.key, r.record.id)]?.status === "in_review",
  ).length;
  const latest = reports
    .filter(
      (r) =>
        reviews[reviewKey(r.player.key, r.record.id)]?.status !== "reviewed",
    )
    .slice(0, 3);
  const pct = fmtPct(completed, reports.length);
  return (
    <section className="card queue-card">
      <CardTitle title="Review queue" subtitle="Evidence and write-ups" />
      <div className="queue-summary">
        <div className="ring" style={{ "--progress": pct + "%" }}>
          <div>
            <strong>
              {pct}
              <small>%</small>
            </strong>
            <span>reviewed</span>
          </div>
        </div>
        <div className="queue-counts">
          <div>
            <span>
              <i className="status-dot green-dot" />
              Reviewed
            </span>
            <strong>{completed}</strong>
          </div>
          <div>
            <span>
              <i className="status-dot amber-dot" />
              In review
            </span>
            <strong>{inReview}</strong>
          </div>
          <div>
            <span>
              <i className="status-dot neutral-dot" />
              Pending
            </span>
            <strong>{pending - inReview}</strong>
          </div>
        </div>
      </div>
      <div className="queue-list">
        <div className="section-label">LATEST TO REVIEW</div>
        {latest.length ? (
          latest.map(({ player, record }) => (
            <button
              className="queue-row"
              key={reviewKey(player.key, record.id)}
              onClick={() => onOpen(player.key, record.id)}
            >
              <Avatar player={player} />
              <span>
                <strong>{player.name}</strong>
                <small>
                  {cases[record.id - 1].short} · {timeOnly(record.filedAt)}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))
        ) : (
          <p className="quiet-empty">
            {reports.length
              ? "All reports reviewed."
              : "No reports submitted yet."}
          </p>
        )}
      </div>
      <button className="text-link" onClick={onAll}>
        View submissions <ArrowRight size={16} />
      </button>
    </section>
  );
}
function Overview({
  data,
  reviews,
  reports,
  navigate,
  select,
  openReview,
  filterCase,
  onExport,
}) {
  const participants = data.players,
    total = participants.length,
    main = participants.reduce((n, p) => n + p.main, 0),
    reportCount = reports.length;
  const completed = reports.filter(
    (r) => reviews[reviewKey(r.player.key, r.record.id)]?.status === "reviewed",
  ).length;
  return (
    <>
      <Header
        title="Event overview"
        subtitle="Monitor investigation progress and keep reviews moving."
      >
        <button className="button secondary" onClick={onExport}>
          <ArrowDownToLine /> Export CSV
        </button>
      </Header>
      <div className="metric-grid">
        <Metric
          label="Investigators"
          value={total}
          detail="Entered this round"
          icon={UsersRound}
          tone="jade"
          action={() => navigate("participants")}
        />
        <Metric
          label="Main cases closed"
          value={main}
          detail={fmtPct(main, total * 5) + "% of all main cases"}
          icon={Flag}
          tone="jade"
          action={() => navigate("participants")}
        />
        <Metric
          label="Reports submitted"
          value={reportCount}
          detail={completed + " reviewed"}
          icon={FileText}
          tone="gold"
          action={() => navigate("submissions")}
        />
        <Metric
          label="Awaiting review"
          value={reportCount - completed}
          detail="Reports requiring attention"
          icon={ClipboardCheck}
          tone="gold"
          action={() => navigate("submissions", "needs-review")}
        />
      </div>
      <div className="overview-grid">
        <CasePerformance players={participants} onCase={filterCase} />
        <ReviewQueue
          reports={reports}
          reviews={reviews}
          onOpen={openReview}
          onAll={() => navigate("submissions", "needs-review")}
        />
      </div>
      <section className="card roster-card">
        <CardTitle
          title="Participant progress"
          subtitle={
            participants.filter((p) => p.main === 5).length +
            " completed all five main cases · " +
            participants.filter((p) => p.finale).length +
            " completed the finale"
          }
        >
          <button
            className="button secondary small"
            onClick={() => navigate("participants")}
          >
            View all <ChevronRight />
          </button>
        </CardTitle>
        <ParticipantsTable
          players={[...participants].sort(rankSort).slice(0, 6)}
          compact
          onSelect={select}
        />
        <div className="card-footer matrix-legend">
          <span>
            <CaseMark record={{ solved: true }} /> Solved
          </span>
          <span>
            <CaseMark record={{ attempts: 1 }} /> In progress
          </span>
          <span>
            <CaseMark record={{}} /> Not started
          </span>
          <span>
            <CaseMark locked record={{}} /> Locked
          </span>
        </div>
      </section>
    </>
  );
}
function SearchBox({ value, setValue, placeholder }) {
  return (
    <label className="search-box">
      <Search size={18} />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value && (
        <button aria-label="Clear search" onClick={() => setValue("")}>
          <X size={16} />
        </button>
      )}
    </label>
  );
}
function ParticipantsPage({ data, select, onExport }) {
  const [query, Q] = useState(""),
    [filter, F] = useState("all"),
    [sort, S] = useState("score"),
    [page, P] = useState(1);
  const list = useMemo(
    () =>
      data.players
        .filter(
          (p) =>
            (filter === "all" || p.status === filter) &&
            (p.name + " " + p.id)
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        )
        .sort(
          sort === "name"
            ? (a, b) => a.name.localeCompare(b.name)
            : sort === "recent"
              ? (a, b) => (b.entered || 0) - (a.entered || 0)
              : rankSort,
        ),
    [data.players, query, filter, sort],
  );
  const pages = Math.max(1, Math.ceil(list.length / 12)),
    current = Math.min(page, pages);
  return (
    <>
      <Header
        title="Participants"
        subtitle="Every entrant, including investigators with zero solves."
      >
        <button className="button secondary" onClick={onExport}>
          <ArrowDownToLine /> Export CSV
        </button>
      </Header>
      <section className="card">
        <div className="filter-bar">
          <SearchBox
            value={query}
            setValue={(v) => {
              Q(v);
              P(1);
            }}
            placeholder="Search name or ID"
          />
          <label className="select-label">
            <span>Status</span>
            <select
              value={filter}
              onChange={(e) => {
                F(e.target.value);
                P(1);
              }}
            >
              <option value="all">All statuses</option>
              {[
                "Entered",
                "In progress",
                "Main complete",
                "Finale complete",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="select-label">
            <span>Sort</span>
            <select
              value={sort}
              onChange={(e) => {
                S(e.target.value);
                P(1);
              }}
            >
              <option value="score">Highest score</option>
              <option value="recent">Most recent entry</option>
              <option value="name">Name A–Z</option>
            </select>
          </label>
          <span className="filter-total">{list.length} participants</span>
        </div>
        <ParticipantsTable
          players={list.slice((current - 1) * 12, current * 12)}
          startRank={(current - 1) * 12 + 1}
          onSelect={select}
        />
        <div className="card-footer pagination">
          <span>
            {list.length
              ? (current - 1) * 12 +
                1 +
                "–" +
                Math.min(current * 12, list.length)
              : "0"}{" "}
            of {list.length}
          </span>
          <div>
            <button
              className="icon-button"
              aria-label="Previous page"
              disabled={current <= 1}
              onClick={() => P(current - 1)}
            >
              <ChevronLeft />
            </button>
            <span>
              Page {current} of {pages}
            </span>
            <button
              className="icon-button"
              aria-label="Next page"
              disabled={current >= pages}
              onClick={() => P(current + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
function SubmissionsPage({
  reports,
  reviews,
  openReview,
  initialCase,
  initialStatus,
}) {
  const [query, Q] = useState(""),
    [status, S] = useState(initialStatus || "all"),
    [caseFilter, C] = useState(initialCase || "all");
  const filtered = reports.filter(({ player, record }) => {
    const review = reviews[reviewKey(player.key, record.id)];
    return (
      (caseFilter === "all" || record.id === Number(caseFilter)) &&
      (status === "all" ||
        (status === "needs-review"
          ? review?.status !== "reviewed"
          : (review?.status || "pending") === status)) &&
      (player.name + " " + player.id)
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    );
  });
  return (
    <>
      <Header
        title="Submissions"
        subtitle="Open reports, assess understanding and record reviewer feedback."
      />
      <section className="card">
        <div className="filter-bar">
          <SearchBox
            value={query}
            setValue={Q}
            placeholder="Search investigator"
          />
          <label className="select-label">
            <span>Case</span>
            <select value={caseFilter} onChange={(e) => C(e.target.value)}>
              <option value="all">All cases</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.short}
                </option>
              ))}
            </select>
          </label>
          <label className="select-label">
            <span>Review status</span>
            <select value={status} onChange={(e) => S(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="needs-review">Needs review</option>
              {Object.entries(reviewLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <span className="filter-total">{filtered.length} reports</span>
        </div>
        <div className="table-wrap desktop-records">
          <table className="data-table submissions-table">
            <thead>
              <tr>
                <th>Investigator</th>
                <th>Case</th>
                <th>Flag</th>
                <th>Submitted</th>
                <th>Review</th>
                <th className="numeric">Grade /100</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ player, record }) => {
                const review = reviews[reviewKey(player.key, record.id)];
                return (
                  <tr key={reviewKey(player.key, record.id)}>
                    <td>
                      <div className="person">
                        <Avatar player={player} />
                        <span>
                          <strong>{player.name}</strong>
                          <small>{player.id}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <strong className="case-title-sm">
                        {cases[record.id - 1].short}
                      </strong>
                      <small className="cell-detail">
                        CASE {String(record.id).padStart(2, "0")}
                      </small>
                    </td>
                    <td>
                      <span
                        className={
                          "inline-status " +
                          (record.solved ? "solved-text" : "muted")
                        }
                      >
                        {record.solved ? (
                          <CheckCircle2 size={15} />
                        ) : (
                          <CircleDashed size={15} />
                        )}{" "}
                        {record.solved ? "Verified" : "Unsolved"}
                      </span>
                    </td>
                    <td className="muted">{dateTime(record.filedAt)}</td>
                    <td>
                      <Badge status={review?.status || "pending"} />
                      {review?.followUp && (
                        <small className="follow-up">Follow-up</small>
                      )}
                    </td>
                    <td className="numeric strong">
                      {review ? reviewScore(review) : "—"}
                    </td>
                    <td>
                      <button
                        className="button secondary small"
                        onClick={() => openReview(player.key, record.id)}
                      >
                        {review ? "Open" : "Review"}
                        <ArrowRight size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filtered.length && (
            <Empty
              icon={ClipboardCheck}
              title="No matching reports"
              text="Reports appear once participants submit their Google Docs links."
            />
          )}
        </div>
        <div className="mobile-records">
          {filtered.map(({ player, record }) => {
            const review = reviews[reviewKey(player.key, record.id)];
            return (
              <article
                className="mobile-record mobile-report"
                key={reviewKey(player.key, record.id)}
              >
                <div className="mobile-record-head">
                  <Avatar player={player} />
                  <span className="mobile-person">
                    <strong>{player.name}</strong>
                    <small>{cases[record.id - 1].title}</small>
                  </span>
                  <span className="mobile-points">
                    {review ? reviewScore(review) : "—"}
                    <small>/100</small>
                  </span>
                </div>
                <div className="mobile-record-foot">
                  <span className={record.solved ? "solved-text" : "muted"}>
                    {record.solved ? "Flag verified" : "Flag unverified"}
                  </span>
                  <span>{dateTime(record.filedAt)}</span>
                </div>
                <div className="mobile-record-foot">
                  <Badge status={review?.status || "pending"} />
                  {review?.followUp && (
                    <span className="follow-up">Follow-up</span>
                  )}
                  <button
                    className="button secondary small"
                    onClick={() => openReview(player.key, record.id)}
                  >
                    {review ? "Open review" : "Review report"}
                    <ArrowRight size={15} />
                  </button>
                </div>
              </article>
            );
          })}
          {!filtered.length && (
            <Empty
              icon={ClipboardCheck}
              title="No matching reports"
              text="Reports appear once participants submit their Google Docs links."
            />
          )}
        </div>
      </section>
    </>
  );
}
function Leaderboard({ data, reviews, select, onExport }) {
  const sorted = [...data.players].sort(rankSort);
  return (
    <>
      <Header
        title="Leaderboard"
        subtitle="Official CTF points, including hint deductions and the optional finale."
      >
        <button className="button secondary" onClick={onExport}>
          <ArrowDownToLine /> Export CSV
        </button>
      </Header>
      <div className="podium">
        {sorted.slice(0, 3).map((p, i) => (
          <button
            className={"card podium-card place-" + i}
            key={p.key}
            onClick={() => select(p.key)}
          >
            <span className="place-number">
              <Trophy size={17} /> {["1st", "2nd", "3rd"][i]}
            </span>
            <Avatar player={p} />
            <strong>{p.name}</strong>
            <span className="podium-score">
              {number.format(p.score)} <small>pts</small>
            </span>
            <span className="muted">
              {p.main}/5 main ·{" "}
              {p.finale ? "Finale solved" : "Finale incomplete"}
            </span>
          </button>
        ))}
      </div>
      <section className="card">
        <CardTitle
          title="Full standings"
          subtitle="Review grades are shown separately from CTF scores."
        />
        <div className="table-wrap desktop-records">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Investigator</th>
                <th>Main cases</th>
                <th>Finale</th>
                <th className="numeric">CTF points</th>
                <th className="numeric">Avg. review</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((p, i) => {
                const graded = Object.values(reviews).filter(
                  (r) => r.participant === p.key && r.status === "reviewed",
                );
                return (
                  <tr key={p.key} onClick={() => select(p.key)}>
                    <td className="mono muted">
                      {String(i + 1).padStart(2, "0")}
                    </td>
                    <td>
                      <button
                        className="person"
                        onClick={(e) => {
                          e.stopPropagation();
                          select(p.key);
                        }}
                      >
                        <Avatar player={p} />
                        <span>
                          <strong>{p.name}</strong>
                          <small>{p.id}</small>
                        </span>
                      </button>
                    </td>
                    <td>{p.main}/5</td>
                    <td>
                      <CaseMark record={p.cases[5]} locked={p.main < 5} />
                    </td>
                    <td className="numeric strong points">
                      {number.format(p.score)}
                    </td>
                    <td className="numeric muted">
                      {graded.length
                        ? Math.round(
                            graded.reduce((n, r) => n + reviewScore(r), 0) /
                              graded.length,
                          ) + " / 100"
                        : "—"}
                    </td>
                    <td>
                      <ChevronRight size={17} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!sorted.length && (
            <Empty
              icon={Trophy}
              title="No standings yet"
              text="Participant scores will appear during the round."
            />
          )}
        </div>
        <MobileParticipants
          players={sorted}
          onSelect={select}
          reviews={reviews}
        />
      </section>
    </>
  );
}
function Drawer({ title, close, back, children }) {
  const ref = useRef();
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="drawer"
      ref={ref}
      aria-labelledby="drawer-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="drawer-shell">
        <div className="drawer-header">
          {back && (
            <button
              className="icon-button"
              aria-label="Back to participant"
              onClick={back}
            >
              <ArrowLeft />
            </button>
          )}
          <h2 id="drawer-title">{title}</h2>
          <button
            className="icon-button close-drawer"
            aria-label="Close panel"
            onClick={close}
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function ParticipantDetail({ player, reviews, openReview }) {
  return (
    <div className="drawer-body">
      <div className="detail-person">
        <Avatar player={player} />
        <div>
          <h3>{player.name}</h3>
          <p>
            {player.id} · Entered {dateTime(player.entered)}
          </p>
        </div>
        <Badge status={player.status} />
      </div>
      <div className="detail-stats">
        <div>
          <small>CTF SCORE</small>
          <strong>{number.format(player.score)}</strong>
          <span>points</span>
        </div>
        <div>
          <small>MAIN CASES</small>
          <strong>{player.main}/5</strong>
          <span>
            {player.finale
              ? "Finale solved"
              : "Finale " + (player.main === 5 ? "unlocked" : "locked")}
          </span>
        </div>
        <div>
          <small>ATTEMPTS</small>
          <strong>{player.attempts}</strong>
          <span>{player.hints} hints used</span>
        </div>
      </div>
      <h3 className="detail-section">Case history</h3>
      <div className="case-detail-list">
        {player.cases.map((record) => {
          const c = cases[record.id - 1],
            review = reviews[reviewKey(player.key, record.id)];
          return (
            <section className="case-detail" key={record.id}>
              <div className="case-detail-head">
                <CaseMark
                  record={record}
                  locked={record.id === 6 && player.main < 5}
                />
                <div>
                  <small>
                    CASE {String(c.id).padStart(2, "0")} · {c.category}
                  </small>
                  <strong>{c.title}</strong>
                </div>
                <span className="points">
                  {caseScore(record)} <small>/ {c.points}</small>
                </span>
              </div>
              <div className="case-detail-meta">
                <span>{record.attempts} attempts</span>
                <span>{record.hints} hints</span>
                <span>
                  {record.solved
                    ? "Solved " + dateTime(record.solvedAt)
                    : "Flag unverified"}
                </span>
              </div>
              <div className="case-detail-actions">
                {record.reportFiled ? (
                  <>
                    <Badge status={review?.status || "pending"} />
                    {review && (
                      <span className="review-grade">
                        {reviewScore(review)}/100
                      </span>
                    )}
                    <button
                      className="button secondary small"
                      onClick={() => openReview(player.key, record.id, true)}
                    >
                      {review ? "Open review" : "Review report"}{" "}
                      <ArrowRight size={15} />
                    </button>
                  </>
                ) : (
                  <span className="muted">Report not submitted</span>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
const vivaPrompts = [
  "Describe the first observation that led you to your next investigation step. How did you verify it?",
  "Walk through the evidence you extracted. Which alternative explanation did you rule out?",
  "Which public sources did you use, and how did you cross-check the aircraft's identity?",
  "Explain how you isolated the relevant traffic. What changed when you adjusted your filter?",
  "Describe how you inspected the signal and why your chosen settings were appropriate.",
  "Explain how each stage led to the next. Which intermediate result was essential and how did you verify it?",
];
function ReviewForm({ player, record, review, source, save, back }) {
  const [scores, score] = useState(review?.scores || emptyScores),
    [status, S] = useState(review?.status || "pending"),
    [notes, N] = useState(review?.notes || ""),
    [viva, V] = useState(review?.viva || ""),
    [follow, F] = useState(review?.followUp || false),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [saved, Done] = useState(false);
  const c = cases[record.id - 1];
  async function submit(e) {
    e.preventDefault();
    B(true);
    E("");
    Done(false);
    try {
      await save({ status, scores, notes, viva, followUp: follow });
      Done(true);
    } catch (err) {
      E(err.message);
    } finally {
      B(false);
    }
  }
  return (
    <form className="review-form" onSubmit={submit}>
      <div className="drawer-body">
        <div className="detail-person">
          <Avatar player={player} />
          <div>
            <h3>{player.name}</h3>
            <p>
              {player.id} · Case {String(c.id).padStart(2, "0")}
            </p>
          </div>
        </div>
        <div className="review-evidence">
          <div className="review-evidence-top">
            <FileText />
            <div>
              <strong>{c.title}</strong>
              <p>
                {record.solved ? "Flag verified" : "Flag unverified"} ·{" "}
                {record.attempts} attempts · {record.hints} hints
              </p>
            </div>
          </div>
          {record.reportUrl ? (
            <a
              className="button secondary full"
              href={record.reportUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open submitted Google Doc <ExternalLink />
            </a>
          ) : (
            <div className="review-hint">
              {source === "demo"
                ? "Sample report for testing the review workflow."
                : "Report link unavailable or invalid."}
            </div>
          )}
        </div>
        <div className="review-heading">
          <h3>Evaluation rubric</h3>
          <span className="grade-pill">
            {reviewScore({ scores })}
            <small>/100</small>
          </span>
        </div>
        <div className="rubric">
          {criteria.map((item) => (
            <label key={item.key} className="rubric-row">
              <span>
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
              <div className="score-input">
                <input
                  type="number"
                  min="0"
                  max={item.max}
                  step="1"
                  aria-label={item.label + " score"}
                  value={scores[item.key]}
                  onChange={(e) => {
                    score({
                      ...scores,
                      [item.key]:
                        e.target.value === "" ? "" : Number(e.target.value),
                    });
                    Done(false);
                  }}
                  required
                />
                <span>/ {item.max}</span>
              </div>
            </label>
          ))}
        </div>
        <label className="field-label" htmlFor="review-notes">
          Reviewer observations
        </label>
        <textarea
          id="review-notes"
          value={notes}
          onChange={(e) => {
            N(e.target.value);
            Done(false);
          }}
          maxLength={4000}
          placeholder="Record gaps, strong evidence and reasoning..."
          rows={3}
        />
        <label className="field-label" htmlFor="review-viva">
          Viva observations
        </label>
        <p className="viva-prompt">
          <BookOpenCheck size={16} /> {vivaPrompts[c.id - 1]}
        </p>
        <textarea
          id="review-viva"
          value={viva}
          onChange={(e) => {
            V(e.target.value);
            Done(false);
          }}
          maxLength={4000}
          rows={3}
          placeholder="Record their explanation or follow-up questions…"
        />
        <label className="follow-check">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => {
              F(e.target.checked);
              Done(false);
            }}
          />{" "}
          Flag for manual follow-up
        </label>
        <label className="field-label" htmlFor="review-status">
          Review status
        </label>
        <select
          id="review-status"
          value={status}
          onChange={(e) => {
            S(e.target.value);
            Done(false);
          }}
        >
          {Object.entries(reviewLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="saved-message" role="status">
            <CheckCircle2 size={17} /> Review saved locally.
          </p>
        )}
      </div>
      <div className="drawer-footer">
        <span className="muted">Local preview storage</span>
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? "Saving…" : "Save review"}
          <Check size={17} />
        </button>
      </div>
    </form>
  );
}
function Workspace({ onLogout }) {
  const [page, setPage] = useState("overview"),
    [source, setSource] = useState("live"),
    [scope, setScope] = useState(""),
    [data, setData] = useState(null),
    [loading, L] = useState(true),
    [error, E] = useState(""),
    [selection, select] = useState(null),
    [review, setReview] = useState(null),
    [initialCase, setInitialCase] = useState("all"),
    [initialStatus, setInitialStatus] = useState("all"),
    [mobileNav, M] = useState(false);
  const request = useRef(0),
    alive = useRef(true);
  const nav = routes.find((r) => r.id === page);
  async function refresh({ manual = false } = {}) {
    const id = ++request.current;
    if (manual || !data) L(true);
    E("");
    try {
      const result = await api(
        "snapshot?source=" +
          encodeURIComponent(source) +
          (scope ? "&scope=" + encodeURIComponent(scope) : ""),
      );
      if (id === request.current && alive.current) {
        setData(result);
        if (!scope) setScope(result.scope);
      }
    } catch (err) {
      if (id === request.current && alive.current) {
        E(err.message);
        if (err.status === 401) onLogout();
      }
    } finally {
      if (id === request.current && alive.current) L(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current++;
    };
  }, []);
  useEffect(() => {
    refresh({ manual: true });
    const timer = setInterval(() => {
      if (source === "live" && !document.hidden) refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [source, scope]);
  const view =
    data?.source === source && (!scope || data.scope === scope) ? data : null;
  const reviews = useMemo(
    () =>
      Object.fromEntries(
        (view?.reviews || []).map((r) => [
          reviewKey(r.participant, r.caseId),
          r,
        ]),
      ),
    [view?.reviews],
  );
  const reports = useMemo(
    () =>
      (view?.players || [])
        .flatMap((player) =>
          player.cases
            .filter((record) => record.reportFiled)
            .map((record) => ({ player, record })),
        )
        .sort((a, b) => (b.record.filedAt || 0) - (a.record.filedAt || 0)),
    [view?.players],
  );
  function navigate(next, status = "all") {
    setPage(next);
    setInitialCase("all");
    setInitialStatus(status);
    M(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function changeSource(next) {
    if (next === source) return;
    request.current++;
    setScope("");
    setSource(next);
    setData(null);
    select(null);
    setReview(null);
  }
  function changeScope(e) {
    setScope(e.target.value);
    select(null);
    setReview(null);
    setData(null);
  }
  function openReview(key, id, fromParticipant = false) {
    setReview({ key, id, fromParticipant });
  }
  const chosenPlayer = view?.players.find((p) => p.key === selection);
  const reviewPlayer =
    review && view?.players.find((p) => p.key === review.key);
  const exportCurrent = () => exportCsv(view.players, view.scope, view.reviews);
  async function saveReview(body) {
    const result = await api("reviews", {
      ...body,
      source,
      scope: view.scope,
      key: review.key,
      caseId: review.id,
    });
    request.current++;
    L(false);
    setData((current) => ({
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
    }));
  }
  async function logOut() {
    try {
      await api("logout", {});
    } finally {
      onLogout();
    }
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className={"sidebar " + (mobileNav ? "mobile-open" : "")}>
        <Brand />
        <div className="sidebar-divider" />
        <div className="sidebar-section">WORKSPACE</div>
        <nav aria-label="Admin navigation">
          {routes.map((r) => (
            <button
              className={"nav-item " + (page === r.id ? "selected" : "")}
              key={r.id}
              aria-current={page === r.id ? "page" : undefined}
              onClick={() => navigate(r.id)}
            >
              <r.icon size={19} />
              <span>{r.name}</span>
              {page === r.id && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="connection-card">
            <span className="connection-icon">
              <Database size={17} />
            </span>
            <span>
              <strong>
                {source === "demo" ? "Sample workspace" : "Neon database"}
              </strong>
              <small>
                <i
                  className={
                    "status-dot " + (error ? "amber-dot" : "green-dot")
                  }
                />
                {source === "demo"
                  ? "Sample data"
                  : error
                    ? "Needs attention"
                    : view
                      ? "Connected"
                      : "Connecting"}
              </small>
            </span>
          </div>
          <div className="admin-user">
            <div className="admin-avatar">
              <ShieldCheck size={19} />
            </div>
            <div>
              <strong>Organizer</strong>
              <small>Local admin preview</small>
            </div>
            <button
              className="icon-button"
              onClick={logOut}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button
          className="mobile-scrim"
          aria-label="Close navigation"
          onClick={() => M(false)}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => M(true)}
            >
              <Menu />
            </button>
            <span className="breadcrumb-root">Midnight Archive</span>
            <ChevronRight size={15} />
            <strong>{nav.name}</strong>
          </div>
          <div className="topbar-actions">
            <div className="seg source-switch" aria-label="Data source">
              <button
                className={source === "live" ? "active" : ""}
                onClick={() => changeSource("live")}
              >
                <Database size={14} /> Live
              </button>
              <button
                className={source === "demo" ? "active" : ""}
                onClick={() => changeSource("demo")}
              >
                Demo
              </button>
            </div>
            {view && source === "live" && (
              <label className="round-select">
                <span>Round</span>
                <select
                  value={view.scope}
                  onChange={changeScope}
                  aria-label="Event round"
                >
                  {view.scopes.map((s) => (
                    <option key={s.scope} value={s.scope}>
                      {scopeName(s.scope)}
                      {s.scope.endsWith("event-google") ? " · Google" : ""}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </label>
            )}
            <button
              className={"icon-button refresh " + (loading ? "spinning" : "")}
              disabled={loading}
              onClick={() => refresh({ manual: true })}
              title="Refresh event data"
              aria-label="Refresh event data"
            >
              <RefreshCw size={19} />
            </button>
          </div>
        </header>
        <main id="main-content" className="main-content">
          <div
            className={"environment " + (source === "demo" ? "demo-env" : "")}
          >
            <span>
              <i
                className={
                  "status-dot " +
                  (source === "demo" ? "amber-dot" : "green-dot")
                }
              />
              {source === "demo"
                ? "SAMPLE DATA · Fictional investigators and reports"
                : view
                  ? "LIVE · " + scopeName(view.scope) + " round"
                  : "LIVE · Loading event data"}
            </span>
            <span>
              {view
                ? "Updated " + timeOnly(view.refreshedAt)
                : "Read-only participant data"}
            </span>
          </div>
          {view && source === "live" && view.scopes.length > 1 && (
            <label className="mobile-round">
              Event round{" "}
              <select value={view.scope} onChange={changeScope}>
                {view.scopes.map((item) => (
                  <option key={item.scope} value={item.scope}>
                    {scopeName(item.scope)}
                    {item.scope.endsWith("event-google") ? " · Google" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {error && (
            <div className="notice error-notice" role="alert">
              <AlertCircle />
              <span>{error}</span>
              <button
                className="button secondary small"
                onClick={() => refresh({ manual: true })}
              >
                Retry
              </button>
            </div>
          )}
          {!view ? (
            loading ? (
              <div className="loading-state">
                <RefreshCw className="spinning" />
                <h2>Loading the archive…</h2>
                <p>Retrieving event progress.</p>
              </div>
            ) : (
              <Empty
                icon={Database}
                title="Event data unavailable"
                text="Try reloading or switch to the clearly labelled demo workspace."
                action={
                  <button
                    className="button secondary"
                    onClick={() => changeSource("demo")}
                  >
                    Open demo <ArrowRight />
                  </button>
                }
              />
            )
          ) : (
            <>
              {page === "overview" && (
                <Overview
                  data={view}
                  reports={reports}
                  reviews={reviews}
                  navigate={navigate}
                  select={select}
                  openReview={openReview}
                  filterCase={(id) => {
                    setInitialCase(id);
                    setInitialStatus("all");
                    setPage("submissions");
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  onExport={exportCurrent}
                />
              )}
              {page === "participants" && (
                <ParticipantsPage
                  data={view}
                  select={select}
                  onExport={exportCurrent}
                />
              )}
              {page === "submissions" && (
                <SubmissionsPage
                  key={initialCase + "-" + initialStatus}
                  reports={reports}
                  reviews={reviews}
                  openReview={openReview}
                  initialCase={initialCase}
                  initialStatus={initialStatus}
                />
              )}
              {page === "leaderboard" && (
                <Leaderboard
                  data={view}
                  reviews={reviews}
                  select={select}
                  onExport={exportCurrent}
                />
              )}
            </>
          )}
          <footer className="workspace-footer">
            <span>The Midnight Archive · Organizer workspace</span>
            <span>Private review data · Local preview</span>
          </footer>
        </main>
      </div>
      {reviewPlayer && review ? (
        <Drawer
          title="Review submission"
          close={() => {
            setReview(null);
            select(null);
          }}
          back={review.fromParticipant ? () => setReview(null) : null}
        >
          <ReviewForm
            key={review.key + ":" + review.id}
            player={reviewPlayer}
            record={reviewPlayer.cases[review.id - 1]}
            review={reviews[reviewKey(review.key, review.id)]}
            source={source}
            save={saveReview}
          />
        </Drawer>
      ) : chosenPlayer ? (
        <Drawer title="Participant detail" close={() => select(null)}>
          <ParticipantDetail
            player={chosenPlayer}
            reviews={reviews}
            openReview={openReview}
          />
        </Drawer>
      ) : null}
    </div>
  );
}
function App() {
  const [auth, A] = useState(null),
    [error, E] = useState("");
  useEffect(() => {
    api("session")
      .then((r) => A(r.authenticated))
      .catch((err) => {
        E(err.message);
        A(false);
      });
  }, []);
  if (auth === null)
    return (
      <div className="boot">
        <Brand />
        <p>Opening admin console…</p>
      </div>
    );
  return auth ? (
    <Workspace onLogout={() => A(false)} />
  ) : (
    <Login onLogin={() => A(true)} />
  );
}
createRoot(document.getElementById("root")).render(<App />);
