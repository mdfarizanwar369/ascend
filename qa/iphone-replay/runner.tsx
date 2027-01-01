"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

export async function report(event: Record<string, unknown>) {
  await fetch("/iphone-qa-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(event) });
}

const clips = ["push-up", "bodyweight-reverse-lunge", "jumping-jack", "pull-ups"];
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const findButton = (root: ParentNode, name: string) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent?.trim() === name);

async function until<T>(read: () => T | null | undefined | false, message: string, timeout = 20000): Promise<T> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = read();
    if (result) return result;
    await pause(100);
  }
  throw new Error(message);
}

function image(canvas: HTMLCanvasElement) {
  const copy = document.createElement("canvas");
  copy.width = 88;
  copy.height = 115;
  const context = copy.getContext("2d")!;
  context.drawImage(canvas, 0, 0, copy.width, copy.height);
  return context.getImageData(0, 0, copy.width, copy.height).data;
}

function changed(first: Uint8ClampedArray, second: Uint8ClampedArray) {
  return first.some((value, index) => Math.abs(value - second[index]) > 20);
}

function snapAt(range: HTMLInputElement, seconds: number, canvases: HTMLCanvasElement[]) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(range, String(seconds));
  range.dispatchEvent(new Event("input", { bubbles: true }));
  range.dispatchEvent(new Event("change", { bubbles: true }));
  const snapshots = canvases.map(image);
  return snapshots;
}

async function exercise(select: HTMLSelectElement, slug: string) {
  select.value = slug;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  const label = select.options[select.selectedIndex]?.text.trim();
  const region = await until(() => Array.from(document.querySelectorAll("section")).find(node =>
    node.getAttribute("aria-label") === `${label} comparison`), `Exercise did not open for ${slug}`);
  const angle = await until(() => {
    const button = findButton(region, "Side view");
    return button && !button.disabled && button;
  }, "Zoe demo did not finish loading", 25000);
  const clip = await fetch(`/iphone-qa-clips/${slug}.mp4`);
  if (!clip.ok) throw new Error("Fixture download failed");
  const transfer = new DataTransfer();
  transfer.items.add(new File([await clip.blob()], `${slug}.mp4`, { type: "video/mp4" }));
  const picker = region.querySelector<HTMLInputElement>('input[aria-label="Choose video"]')!;
  picker.files = transfer.files;
  picker.dispatchEvent(new Event("change", { bubbles: true }));

  const action = await until(() => {
    const button = findButton(region, "Build 3D replay");
    return button && !button.disabled && button;
  }, "The clip never became ready");
  const started = performance.now();
  action.click();
  const replay = await until(() => {
    const status = Array.from(region.querySelectorAll('[role="status"]')).map(node => node.textContent).join(" ");
    if (/lost sight|could not open|frame could not be read/.test(status)) throw new Error(status);
    const canvas = region.querySelector<HTMLCanvasElement>('canvas[aria-label="Your rotatable 3D movement replay"]:not([hidden])');
    return canvas && canvas.clientWidth > 0 && canvas;
  }, "3D replay did not open", 65000);
  const buildSeconds = Math.round((performance.now() - started) / 100) / 10;
  const zoe = region.querySelector<HTMLCanvasElement>('canvas[aria-label^="Zoe"]')!;
  const range = region.querySelector<HTMLInputElement>('input[aria-label="Playback position"]')!;
  angle.click();
  const before = snapAt(range, 1.05, [replay, zoe]);
  const after = snapAt(range, 2.15, [replay, zoe]);
  const play = await until(() => findButton(region, "Play"), "Play control missing");
  const from = Number(range.value);
  play.click();
  await until(() => Number(range.value) > from + .18 || (from > 4.5 && Number(range.value) > .18), "Shared playback did not advance");
  findButton(region, "Pause")?.click();
  findButton(region, "Video")?.click();
  await until(() => replay.hidden && Array.from(region.querySelectorAll("h3")).some(heading => heading.textContent === "Your video"), "Original video did not reopen");
  findButton(region, "3D replay")?.click();
  await until(() => !replay.hidden, "Replay toggle did not restore the avatar");
  replay.scrollIntoView({ block: "center" });
  await report({ phase: "exercise", slug, label, passed: true, buildSeconds, replayScrubPixels: changed(before[0], after[0]), zoeScrubPixels: changed(before[1], after[1]) });
  await pause(2400);
  findButton(region, "Remove clip")?.click();
  await until(() => region.textContent?.includes("Add your video") && !findButton(region, "3D replay"), "Removing the clip left a previous replay");
}

const active = new Set<string>();

async function run(role: string, compare: boolean) {
  const native = (window as Window & { Capacitor?: { getPlatform: () => string } }).Capacitor?.getPlatform() === "ios";
  if (!native) throw new Error("The test did not run in the installed Ascend iOS application");
  if (!compare) {
    const compareLink = await until(() => document.querySelector<HTMLAnchorElement>('nav[aria-label="3D preview"] a[href*="compare"]'), "Owner comparison entry missing");
    compareLink.click();
    return;
  }
  if (role !== "owner") {
    await until(() => document.querySelector("main")?.textContent?.includes("This preview is unavailable for this account."), "Direct comparison link was not denied");
    if (document.querySelector('input[aria-label="Choose video"], canvas')) throw new Error("A gated comparison control rendered");
    if (performance.getEntriesByType("resource").some(entry => entry.name.includes("/pose-replay/"))) {
      throw new Error("The denied account requested replay assets");
    }
    await report({ phase: "denied", role, native });
    if (role === "gym") await report({ phase: "done" });
    else location.replace("/iphone-qa?as=gym");
    return;
  }
  const select = await until(() => document.querySelector<HTMLSelectElement>('main select'), "Owner picker missing");
  await report({ phase: "owner", native, options: select.options.length, webkit: navigator.userAgent });
  for (const slug of clips) {
    try {
      await exercise(select, slug);
    } catch (error) {
      await report({ phase: "exercise", slug, passed: false, error: String(error) });
    }
  }
  location.replace("/iphone-qa?as=member");
}

export function NativeReplayQa() {
  const params = useSearchParams();
  const compare = params.get("view") === "compare";
  useEffect(() => {
    if (location.hostname !== "localhost") return;
    const role = sessionStorage.getItem("iphone-qa-role");
    if (!role) return;
    const key = `${role}:${compare}`;
    if (active.has(key)) return;
    active.add(key);
    void run(role, compare).catch(error => report({ phase: "fatal", role, error: String(error) }));
  }, [compare]);
  return null;
}
