import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

export default function NavBar({ lang }) {
  const location  = useLocation();
  const [open, setOpen] = useState(false);

  const links = [
    { path: "/",            label: "Home" },
    { path: "/detect",      label: "Report Damage" },
    { path: "/track",       label: "Track Report" },
    { path: "/about",       label: "About" },
    { path: "/admin/login", label: "Admin Portal" },
  ];

  const isActive = (path) =>
    path === "/" ? location.pathname === "/" : location.pathname.startsWith(path);

  return (
    <nav className="gov-nav" role="navigation" aria-label="Main navigation">
      <div className="gov-nav-inner">

        {/* Desktop */}
        <div className="gov-nav-links">
          {links.map(link => (
            <Link
              key={link.path}
              to={link.path}
              className={`gov-nav-link ${isActive(link.path) ? "gov-nav-link-active" : ""}`}
            >
              {link.label}
            </Link>
          ))}
        </div>

        {/* Mobile hamburger */}
        <button
          className="gov-nav-hamburger"
          onClick={() => setOpen(o => !o)}
          aria-label="Toggle menu"
          aria-expanded={open}
        >
          {open ? "✕" : "☰"}
        </button>
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className="gov-nav-mobile">
          {links.map(link => (
            <Link
              key={link.path}
              to={link.path}
              className={`gov-nav-mobile-link ${isActive(link.path) ? "gov-nav-mobile-active" : ""}`}
              onClick={() => setOpen(false)}
            >
              {link.label}
            </Link>
          ))}
        </div>
      )}

      <style>{`
        .gov-nav {
          background: var(--gov-blue-dark, #002244);
          border-bottom: 3px solid var(--saffron, #FF6600);
          font-family: 'Noto Sans', sans-serif;
          position: relative;
          z-index: 100;
        }
        .gov-nav-inner {
          max-width: 1280px;
          margin: 0 auto;
          padding: 0 2rem;
          display: flex;
          align-items: stretch;
          justify-content: space-between;
        }

        /* ── Desktop links ── */
        .gov-nav-links {
          display: flex;
          align-items: stretch;
          gap: 0;
        }
        .gov-nav-link {
          display: flex;
          align-items: center;
          padding: 0.85rem 1.1rem;
          color: rgba(255,255,255,0.78);
          text-decoration: none;
          font-size: 0.88rem;
          font-weight: 600;
          letter-spacing: 0.02em;
          border-bottom: 3px solid transparent;
          margin-bottom: -3px;
          transition: color 0.2s, border-color 0.2s, background 0.2s;
          white-space: nowrap;
        }
        .gov-nav-link:hover {
          color: #fff;
          background: rgba(255,255,255,0.06);
          border-bottom-color: rgba(255,255,255,0.3);
        }
        .gov-nav-link-active {
          color: #fff !important;
          border-bottom-color: var(--saffron, #FF6600) !important;
          background: rgba(255,255,255,0.08);
        }

        /* ── Hamburger ── */
        .gov-nav-hamburger {
          display: none;
          background: none;
          border: none;
          color: #fff;
          font-size: 1.3rem;
          cursor: pointer;
          padding: 0.75rem 0.5rem;
          line-height: 1;
        }

        /* ── Mobile drawer ── */
        .gov-nav-mobile {
          display: flex;
          flex-direction: column;
          background: var(--gov-blue, #003366);
          border-top: 1px solid rgba(255,255,255,0.1);
        }
        .gov-nav-mobile-link {
          padding: 0.85rem 1.5rem;
          color: rgba(255,255,255,0.8);
          text-decoration: none;
          font-size: 0.9rem;
          font-weight: 600;
          border-left: 3px solid transparent;
          transition: background 0.2s, color 0.2s, border-color 0.2s;
        }
        .gov-nav-mobile-link:hover {
          background: rgba(255,255,255,0.08);
          color: #fff;
        }
        .gov-nav-mobile-active {
          color: #fff !important;
          border-left-color: var(--saffron, #FF6600) !important;
          background: rgba(255,255,255,0.06);
        }

        /* ── Responsive ── */
        @media (max-width: 768px) {
          .gov-nav-links    { display: none; }
          .gov-nav-hamburger { display: flex; align-items: center; }
          .gov-nav-inner    { padding: 0 1rem; }
        }
      `}</style>
    </nav>
  );
}