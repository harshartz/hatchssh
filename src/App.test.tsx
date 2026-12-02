import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { App } from "./App";

describe("NEXSSH Application Shell", () => {
  it("renders sidebar branding and dashboard metrics", () => {
    render(<App />);
    expect(screen.getByText(/One Gateway\. All Servers\./i)).toBeInTheDocument();
    expect(screen.getByText("Infrastructure Overview")).toBeInTheDocument();
    expect(screen.getByText("Total Servers")).toBeInTheDocument();
  });

  it("opens the New Connection modal and validates required fields", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /New Connection/i }));
    expect(screen.getByText("New SSH Connection")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(screen.getByText("Connection Name is required.")).toBeInTheDocument();
  });
});
