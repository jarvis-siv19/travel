import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { applyTheme } from "./themes.js";
import "./styles.css";

// Paint the theme before React mounts so there's no flash of the wrong palette.
try {
  const saved = JSON.parse(localStorage.getItem("travel.passport.v1") ?? "{}");
  applyTheme(saved?.settings?.theme);
} catch {
  applyTheme();
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
