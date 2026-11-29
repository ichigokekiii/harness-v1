const key = "harness-school-colors";
const eventName = "harness-school-colors";

export function readSchoolColors() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(key) === "on";
}

export function writeSchoolColors(on: boolean) {
  window.localStorage.setItem(key, on ? "on" : "off");
  window.dispatchEvent(new Event(eventName));
}

export function subscribeSchoolColors(onChange: () => void) {
  window.addEventListener(eventName, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(eventName, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function applySchoolColors(institutionId: string | null, on: boolean) {
  const root = document.documentElement;
  if (on && institutionId) root.dataset.school = institutionId;
  else delete root.dataset.school;
}
