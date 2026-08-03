import { useEffect, useMemo, useRef, useState } from "react";
import { flagOf, getRegion, regionName, searchRegions } from "../../regions.js";

/** Type-ahead over every country, state and continent, plus ISO codes. */
export default function Search({ onPick, marked }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const inputRef = useRef(null);

  const results = useMemo(() => (query.trim() ? searchRegions(query, 30) : []), [query]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    const away = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);

  // "/" focuses search from anywhere, the way every map app worth using does.
  useEffect(() => {
    const key = (e) => {
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const choose = (id) => {
    if (!id) return;
    onPick(id);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") choose(results[active]);
    else if (e.key === "Escape") { setQuery(""); setOpen(false); inputRef.current?.blur(); }
  };

  return (
    <div className="search" ref={boxRef}>
      <span className="search__icon" aria-hidden>⌕</span>
      <input
        ref={inputRef}
        value={query}
        placeholder="Search a country or state    /"
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        aria-label="Search places"
      />
      {open && results.length > 0 && (
        <div className="search__results" role="listbox">
          {results.map((id, i) => {
            const r = getRegion(id);
            return (
              <button
                key={id}
                className="search__row"
                data-active={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(id)}
                role="option"
                aria-selected={i === active}
              >
                <span>{flagOf(id)}</span>
                <span>{r.name}</span>
                {marked?.has(id) && <span style={{ color: "var(--accent)", fontSize: 11 }}>●</span>}
                <small>
                  {r.level === "country" ? r.continent : regionName(r.parent)}
                </small>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
