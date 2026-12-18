// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

let ruta = "/";
vi.mock("next/navigation", () => ({ usePathname: () => ruta }));

import { NavMenu } from "../nav-menu";

afterEach(() => {
  cleanup();
  ruta = "/";
});

function montar() {
  return render(
    <NavMenu>
      <span>Edificios</span>
    </NavMenu>,
  );
}

describe("NavMenu", () => {
  it("empieza cerrado y enlaza el boton con el panel", () => {
    montar();
    const boton = screen.getByRole("button", { name: "Menu" });
    expect(boton.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(boton.getAttribute("aria-controls")!);
    expect(panel?.className).toContain("hidden");
    expect(panel?.textContent).toContain("Edificios");
  });

  it("abre y cierra con el boton", async () => {
    montar();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    const boton = screen.getByRole("button", { name: "Cerrar menu" });
    expect(boton.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("menu-principal")?.className).not.toMatch(/(^| )hidden /);
    await user.click(boton);
    expect(screen.getByRole("button", { name: "Menu" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("se cierra al navegar", async () => {
    const { rerender } = montar();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    ruta = "/edificios";
    rerender(
      <NavMenu>
        <span>Edificios</span>
      </NavMenu>,
    );
    expect(screen.getByRole("button", { name: "Menu" }).getAttribute("aria-expanded")).toBe("false");
  });
});
