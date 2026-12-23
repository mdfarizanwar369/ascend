import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queueMealPhoto, takeMealPhoto } from "@/lib/mealPhotoHandoff";
import { MealActions } from "./MealActions";

const session = vi.hoisted(() => ({ uid: "member", push: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ getFirebaseClientAuth: () => ({ currentUser: session }) }));
vi.mock("next/navigation", () => ({ useRouter: () => session }));
vi.mock("@/lib/iosFeedback", () => ({ iosFeedback: vi.fn() }));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  session.uid = "member";
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("offers all three paths and passes the captured file once without putting it in the URL", () => {
  const close = vi.fn();
  const { container } = render(<MealActions close={close} />);
  expect(screen.getByRole("link", { name: "Describe meal" })).toHaveAttribute("href", "/food-log?entry=describe");
  expect(screen.getByRole("link", { name: "Manual entry" })).toHaveAttribute("href", "/food-log?entry=manual");
  const input = container.querySelector<HTMLInputElement>('input[capture="environment"]')!;
  const open = vi.spyOn(input, "click");
  fireEvent.click(screen.getByRole("button", { name: "Take photo" }));
  expect(open).toHaveBeenCalledOnce();
  const file = new File(["meal"], "meal.jpg", { type: "image/jpeg" });
  fireEvent.change(input, { target: { files: [file] } });
  expect(session.push).toHaveBeenCalledWith("/food-log?entry=photo");
  expect(close).toHaveBeenCalledOnce();
  expect(takeMealPhoto()).toBe(file);
  expect(takeMealPhoto()).toBeNull();
});

it("discards the photo on account changes and expiry", () => {
  vi.useFakeTimers();
  const file = new File(["meal"], "meal.jpg");
  queueMealPhoto(file);
  session.uid = "another-member";
  expect(takeMealPhoto()).toBeNull();
  queueMealPhoto(file);
  vi.advanceTimersByTime(31_000);
  expect(takeMealPhoto()).toBeNull();
});
