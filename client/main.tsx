import { createRoot } from "react-dom/client";
import "@fontsource-variable/saira/wdth.css";
import "./ui/style.css";
import { game } from "./game/game.ts";
import { App } from "./ui/App.tsx";
import { sound } from "./audio/sound.ts";
import { listen } from "./game/input.ts";
import { listenNav } from "./ui/nav.ts";

const root = createRoot(document.getElementById("root")!), gl = document.createElement("canvas").getContext("webgl2");
if (!gl) root.render(<div className="fatal"><h1>Vitrane needs WebGL 2</h1><p>Your browser couldn't start 3D graphics. Turn on hardware acceleration in its settings, or try the latest Chrome, Edge, Firefox or Safari.</p></div>);
else { gl.getExtension("WEBGL_lose_context")?.loseContext(); root.render(<App />); listen(); listenNav(); void game.start(document.getElementById("lake") as HTMLCanvasElement); }
if (new URLSearchParams(location.search).has("debug")) Object.assign(window, { game, sound });
