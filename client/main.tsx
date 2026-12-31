import { createRoot } from "react-dom/client";
import "@fontsource/big-shoulders-display/600.css";
import "@fontsource/big-shoulders-display/800.css";
import "@fontsource-variable/albert-sans";
import "./ui/style.css";
import { game } from "./game/game.ts";
import { App } from "./ui/App.tsx";
import { listen } from "./game/input.ts";

const root = createRoot(document.getElementById("root")!);
try { game.start(document.getElementById("lake") as HTMLCanvasElement); listen(); root.render(<App />); }
catch (e) { console.error(e); root.render(<div className="fatal"><h1>Vitrane needs WebGL 2</h1><p>Your browser couldn't start 3D graphics. Turn on hardware acceleration in its settings, or try the latest Chrome, Edge, Firefox or Safari.</p></div>); }
if (new URLSearchParams(location.search).has("debug")) (window as unknown as { game: typeof game }).game = game;
