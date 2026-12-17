// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Avatar, Breadcrumbs, Button, Field, Input } from "../index.js";

afterEach(cleanup);

describe("ui primitives", () => {
  it("disables and marks busy a loading button", () => {
    render(<Button loading>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("wires field errors to the control", () => {
    render(<Field id="email" label="Email" error="Required">{(aria) => <Input {...aria} />}</Field>);
    const input = screen.getByLabelText("Email");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("email-error");
    expect(screen.getByRole("alert").textContent).toBe("Required");
  });

  it("marks the last breadcrumb as the current page", () => {
    render(
      <Breadcrumbs
        items={[{ label: "Home", href: "/" }, { label: "Settings" }]}
        renderLink={(item) => <a href={item.href}>{item.label}</a>}
      />,
    );
    expect(screen.getByRole("link", { name: "Home" })).toBeTruthy();
    expect(screen.getByText("Settings").getAttribute("aria-current")).toBe("page");
  });

  it("derives initials", () => {
    const { container } = render(<Avatar name="Avery Admin" />);
    expect(container.textContent).toBe("AA");
  });
});
