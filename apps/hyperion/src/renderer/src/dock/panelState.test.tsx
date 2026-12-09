import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { PanelStateKey, PanelStates, usePanelState } from "./panelState";
import type { PanelStore } from "./panelState";

const COUNT = new PanelStateKey("count", 0);

interface CounterProps {
  readonly store: PanelStore;
}

function Counter({ store }: CounterProps) {
  const [count, setCount] = usePanelState(store, COUNT);
  return (
    <button
      type="button"
      onClick={() => {
        setCount(count + 1);
      }}
    >
      {`COUNT ${count}`}
    </button>
  );
}

describe("the panel state stores", () => {
  it("keeps an instance's state across an unmount", async () => {
    const user = userEvent.setup();
    const store = new PanelStates().of("test-pattern");
    const first = render(<Counter store={store} />);
    await user.click(screen.getByRole("button", { name: "COUNT 0" }));
    await user.click(screen.getByRole("button", { name: "COUNT 1" }));

    first.unmount();
    render(<Counter store={store} />);

    expect(screen.getByRole("button", { name: "COUNT 2" })).toBeInTheDocument();
  });

  it("discards a further copy's state", () => {
    const states = new PanelStates();
    states.of("test-pattern").write(COUNT, 3);
    states.of("test-pattern:2").write(COUNT, 5);

    states.hidden("test-pattern");
    states.hidden("test-pattern:2");

    expect([
      states.of("test-pattern").read(COUNT),
      states.of("test-pattern:2").read(COUNT),
    ]).toEqual([3, 0]);
  });
});
