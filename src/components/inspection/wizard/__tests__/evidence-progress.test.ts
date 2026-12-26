import { describe, expect, it } from "vitest";
import { evidenceProgress } from "../logic";
import type { Draft } from "../types";

const item = (status: "uploading" | "queued" | "done" | "error") => ({ id: status, status, preview: "" });

describe("evidenceProgress: el chip de subida del wizard (v289)", () => {
  it("cuenta fotos, fotos de daños y documentos; los daños sin foto no cuentan", () => {
    const draft = {
      photos: [item("done"), item("uploading"), item("queued")],
      damages: [{ id: "d1", photo: item("error") }, { id: "d2" }],
      documents: [item("done")],
    } as unknown as Draft;
    expect(evidenceProgress(draft)).toEqual({ total: 5, done: 2, pending: 2, failed: 1 });
  });

  it("sin evidencia, todo en cero", () => {
    expect(evidenceProgress({ photos: [], damages: [], documents: [] } as unknown as Draft)).toEqual({
      total: 0,
      done: 0,
      pending: 0,
      failed: 0,
    });
  });
});
