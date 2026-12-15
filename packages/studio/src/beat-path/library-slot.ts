/** Subjects can share a guide and music while keeping independent editor workspaces. */
export const librarySlot = (example: string, subject?: string) => subject ? example + ":" + subject : example;
export const guideSlot = (slot: string) => slot.split(":", 1)[0];
export const slotSubject = (slot: string) => slot.includes(":") ? slot.slice(slot.indexOf(":") + 1) : undefined;
export const slotLabel = (slot: string) => slot === "own" ? "Your own" : `Example ${Number(guideSlot(slot)) + 1}${slotSubject(slot) ? " · " + slotSubject(slot) : ""}`;
