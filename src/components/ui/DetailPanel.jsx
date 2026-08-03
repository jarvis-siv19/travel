import { useState } from "react";
import {
  MODES, MODE_IDS, MONTHS, MIN_YEAR, STATUSES, STATUS_IDS,
  chronological, formatWhen, maxYear, newId,
} from "../../travelData.js";
import { countryOf, flagOf, getRegion, regionName, subdivisionsOf } from "../../regions.js";

/**
 * The panel for one place: its visits, and the form to add another.
 * Everything here edits through callbacks — it holds no travel state of its own.
 */
export default function DetailPanel({
  placeId, doc, palette, onClose, onAddVisit, onUpdateVisit, onRemoveVisit,
  onSetHome, onExpand, expanded, onPick,
}) {
  const region = getRegion(placeId);
  const [draft, setDraft] = useState(null);

  if (!region) return null;

  const visits = chronological(doc.visits.filter((v) => v.place === placeId));
  const country = countryOf(placeId);
  const subs = region.level === "country" ? subdivisionsOf(placeId) : [];
  const isHome = doc.profile.home === placeId;
  const parentName = region.level === "subdivision" ? regionName(region.parent) : null;

  const startDraft = () =>
    setDraft({
      id: newId("v"),
      place: placeId,
      status: "visited",
      year: "",
      month: "",
      mode: "flight",
      tripId: null,
      notes: "",
    });

  const commit = () => {
    onAddVisit({
      ...draft,
      year: draft.year ? Number(draft.year) : null,
      month: draft.year && draft.month ? Number(draft.month) : null,
    });
    setDraft(null);
  };

  const markedSubs = subs.filter((id) => doc.visits.some((v) => v.place === id));

  return (
    <div className="detail">
      <div className="detail__head">
        <span className="detail__flag">{flagOf(placeId)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 className="detail__title">{region.name}</h3>
          <div className="detail__meta">
            {region.level === "country"
              ? `${region.continent ?? "—"} · ${placeId}`
              : `${region.type ?? "State"} of ${parentName} · ${placeId}`}
            {isHome && " · Home"}
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close" aria-label="Close">✕</button>
      </div>

      <div className="detail__body">
        {visits.length === 0 && !draft && (
          <p className="empty">
            You haven't marked {region.name} yet.
            <br />
            Add a visit and it lights up on the map.
          </p>
        )}

        {visits.map((v) => (
          <div className="visit" key={v.id}>
            <span className="visit__mode" title={MODES[v.mode]?.label}>
              {MODES[v.mode]?.glyph ?? "•"}
            </span>
            <div className="visit__body">
              <div className="visit__when">
                {formatWhen(v)}
                <span
                  style={{
                    marginLeft: 8, fontSize: 11, fontWeight: 600,
                    color: palette[v.status], letterSpacing: "0.03em",
                  }}
                >
                  {STATUSES[v.status].short.toUpperCase()}
                </span>
              </div>
              {v.tripId && (
                <div className="visit__sub">
                  {doc.trips.find((t) => t.id === v.tripId)?.name}
                </div>
              )}
              {v.notes && <p>{v.notes}</p>}
            </div>
            <button
              className="icon-btn"
              style={{ width: 26, height: 26, border: 0 }}
              onClick={() => onRemoveVisit(v.id)}
              title="Remove this visit"
              aria-label="Remove this visit"
            >
              ✕
            </button>
          </div>
        ))}

        {draft ? (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
            <div className="field">
              <label>Status</label>
              <div className="chips">
                {STATUS_IDS.map((id) => (
                  <button
                    key={id}
                    className="chip"
                    aria-pressed={draft.status === id}
                    style={draft.status === id ? { color: palette[id] } : undefined}
                    onClick={() => setDraft({ ...draft, status: id })}
                  >
                    {STATUSES[id].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label>Year</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_YEAR}
                  max={maxYear()}
                  placeholder="optional"
                  value={draft.year}
                  onChange={(e) => setDraft({ ...draft, year: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Month</label>
                <select
                  value={draft.month}
                  disabled={!draft.year}
                  onChange={(e) => setDraft({ ...draft, month: e.target.value })}
                  title={draft.year ? undefined : "Add a year first"}
                >
                  <option value="">—</option>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>{m}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label>How you got there</label>
              <div className="chips">
                {MODE_IDS.map((id) => (
                  <button
                    key={id}
                    className="chip"
                    aria-pressed={draft.mode === id}
                    style={draft.mode === id ? { color: palette.accent } : undefined}
                    onClick={() => setDraft({ ...draft, mode: id })}
                  >
                    {MODES[id].glyph} {MODES[id].label}
                  </button>
                ))}
              </div>
            </div>

            {doc.trips.length > 0 && (
              <div className="field">
                <label>Trip</label>
                <select
                  value={draft.tripId ?? ""}
                  onChange={(e) => setDraft({ ...draft, tripId: e.target.value || null })}
                >
                  <option value="">None</option>
                  {doc.trips.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="field">
              <label>Notes</label>
              <textarea
                placeholder="What do you want to remember?"
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn--primary" onClick={commit}>Save visit</button>
              <button className="btn btn--ghost" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="btn btn--primary btn--full" onClick={startDraft} style={{ marginTop: 6 }}>
            + Add a visit
          </button>
        )}

        {region.level === "subdivision" && !draft && (
          <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--line)", display: "flex", gap: 8 }}>
            <button className="btn" style={{ flex: 1 }} onClick={() => onExpand(region.parent)}>
              {expanded.includes(region.parent)
                ? `Collapse ${parentName}`
                : `Show all of ${parentName}'s states`}
            </button>
            <button className="btn btn--ghost" onClick={() => onPick(region.parent)}>
              {flagOf(region.parent)}
            </button>
          </div>
        )}

        {subs.length > 0 && !draft && (
          <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <span style={{ fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--inkFaint)", fontWeight: 600 }}>
                {subs.length} states & regions
              </span>
              <button className="btn btn--ghost" style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => onExpand(placeId)}>
                {expanded.includes(placeId) ? "Collapse on map" : "Open on map"}
              </button>
            </div>
            {markedSubs.length > 0 && (
              <div className="chips" style={{ marginBottom: 10 }}>
                {markedSubs.map((id) => (
                  <button key={id} className="chip" onClick={() => onPick(id)}>{regionName(id)}</button>
                ))}
              </div>
            )}
            <p style={{ margin: 0, fontSize: 12, color: "var(--inkFaint)", lineHeight: 1.55 }}>
              Marking {region.name} itself counts the whole country. Open it on the map
              to mark individual states.
            </p>
          </div>
        )}
      </div>

      <div className="detail__foot">
        <button className="btn btn--ghost btn--full" onClick={() => onSetHome(isHome ? null : placeId)}>
          {isHome ? "Unset as home" : "Set as home"}
        </button>
      </div>
    </div>
  );
}
