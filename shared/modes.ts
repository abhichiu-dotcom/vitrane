/** The ways to play. A new mode is a new entry here; nothing else asks which mode it is, only what its rules are. */
export type ModeId = "classic" | "arcade" | "teams" | "squads";
export type Rules = {
  id: ModeId; name: string; line: string;
  /** 0 means everyone for themselves */ sides: number;
  /** riders come back after a crash, and their glass keeps standing */ respawn: boolean;
  /** played against the clock; otherwise in rounds, until one is left */ timed: boolean;
  /** the arena closes in on long rounds */ shrink: boolean;
  /** offered to strangers, not only in private rooms and practice */ open: boolean;
};
export const modes: Rules[] = [
  { id: "arcade", name: "Arcade", line: "Crash, come back, keep scoring. Highest score when time runs out wins.", sides: 0, respawn: true, timed: true, shrink: false, open: true },
  { id: "classic", name: "Classic", line: "One life a round. The last one riding takes it.", sides: 0, respawn: false, timed: false, shrink: true, open: true },
  { id: "teams", name: "Team battle", line: "Orange against Blue, with respawns. Every point counts for your side.", sides: 2, respawn: true, timed: true, shrink: false, open: true },
  { id: "squads", name: "Team elimination", line: "Orange against Blue, one life a round.", sides: 2, respawn: false, timed: false, shrink: true, open: false },
];
export const rulesOf = (id: string): Rules => modes.find((m) => m.id === id) ?? modes[0];
export const isMode = (id: unknown): id is ModeId => modes.some((m) => m.id === id);
export const teamColors = ["#ff8a2b", "#4a86ff", "#2fe39a", "#ff4f8b"];
export const teamNames = ["Orange", "Blue", "Green", "Rose"];
export const lengths = [3, 5, 10], roundCounts = [1, 3, 5];
