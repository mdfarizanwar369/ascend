import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useConfirmRemoval } from "./useConfirmRemoval";

vi.mock("@/lib/appEdition", () => ({ isIosApp: () => true }));
vi.mock("@/lib/iosFeedback", () => ({ iosFeedback: vi.fn() }));

const remove = vi.fn();
function Record() {
  const { confirmRemoval, removalDialog } = useConfirmRemoval();
  return <>
    <button onClick={async () => { if (await confirmRemoval("Remove this entry?")) remove(); }}>Remove</button>
    {removalDialog}
  </>;
}

function pointer(button: HTMLElement, event: string, x = 0) {
  fireEvent(button, Object.assign(new Event(event, { bubbles: true }), {
    clientX: x, clientY: 0, pointerId: 1, isPrimary: true, button: 0
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  remove.mockClear();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  render(<Record />);
  fireEvent.click(screen.getByText("Remove"));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("cancels early release, movement outside and interruption, then deletes once on a full hold and release", async () => {
  const button = screen.getByRole("button", { name: "Hold to delete" });
  button.setPointerCapture = vi.fn();
  pointer(button, "pointerdown");
  act(() => vi.advanceTimersByTime(300));
  pointer(button, "pointerup");
  pointer(button, "pointerdown");
  pointer(button, "pointermove", -1);
  act(() => vi.advanceTimersByTime(1000));
  pointer(button, "pointerup");
  pointer(button, "pointerdown");
  pointer(button, "pointercancel");
  act(() => vi.advanceTimersByTime(1000));
  pointer(button, "pointerup");
  pointer(button, "pointerdown");
  act(() => vi.advanceTimersByTime(850));
  expect(screen.getByText("Release to delete")).toBeInTheDocument();
  expect(remove).not.toHaveBeenCalled();
  await act(async () => pointer(button, "pointerup"));
  expect(remove).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("suppresses touch-generated taps on the screen beneath a closing dialog", () => {
  const tap = new Event("touchstart", { bubbles: true, cancelable: true });
  fireEvent(screen.getByText("Hold to delete"), tap);
  expect(tap.defaultPrevented).toBe(true);
  expect(remove).not.toHaveBeenCalled();
});

it("requires a second non-pointer activation and supports cancellation", async () => {
  fireEvent.click(screen.getByText("Hold to delete"), { detail: 0 });
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(screen.getByText("Remove"));
  fireEvent.click(screen.getByText("Hold to delete"), { detail: 0 });
  await act(async () => { fireEvent.click(screen.getByText("Confirm delete"), { detail: 0 }); });
  expect(remove).toHaveBeenCalledOnce();
});
