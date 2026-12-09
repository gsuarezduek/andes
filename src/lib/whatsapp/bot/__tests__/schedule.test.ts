import { describe, expect, it } from "vitest";
import { isWithinBotSchedule, mendozaHour, scheduleLabel, scheduleShortLabel } from "@/lib/whatsapp/bot/schedule";

// Mendoza es UTC-3 todo el año.
const at = (mendozaTime: string) => new Date(`2026-12-09T${mendozaTime}:00-03:00`);
const night = { scheduleEnabled: true, scheduleFromHour: 20, scheduleToHour: 8 };

describe("mendozaHour", () => {
  it("devuelve la hora local de Mendoza", () => {
    expect(mendozaHour(at("00:30"))).toBe(0);
    expect(mendozaHour(at("19:59"))).toBe(19);
    expect(mendozaHour(new Date("2026-12-09T02:00:00Z"))).toBe(23);
  });
});

describe("isWithinBotSchedule", () => {
  it("sin horario responde siempre", () => {
    expect(isWithinBotSchedule({ ...night, scheduleEnabled: false }, at("12:00"))).toBe(true);
  });

  it("de noche (20 → 8) cruza la medianoche", () => {
    expect(isWithinBotSchedule(night, at("20:00"))).toBe(true);
    expect(isWithinBotSchedule(night, at("23:45"))).toBe(true);
    expect(isWithinBotSchedule(night, at("03:00"))).toBe(true);
    expect(isWithinBotSchedule(night, at("07:59"))).toBe(true);
    expect(isWithinBotSchedule(night, at("08:00"))).toBe(false);
    expect(isWithinBotSchedule(night, at("13:00"))).toBe(false);
    expect(isWithinBotSchedule(night, at("19:59"))).toBe(false);
  });

  it("un rango dentro del mismo día", () => {
    const day = { scheduleEnabled: true, scheduleFromHour: 9, scheduleToHour: 18 };
    expect(isWithinBotSchedule(day, at("08:59"))).toBe(false);
    expect(isWithinBotSchedule(day, at("09:00"))).toBe(true);
    expect(isWithinBotSchedule(day, at("17:59"))).toBe(true);
    expect(isWithinBotSchedule(day, at("18:00"))).toBe(false);
  });

  it("desde = hasta es todo el día", () => {
    expect(isWithinBotSchedule({ scheduleEnabled: true, scheduleFromHour: 8, scheduleToHour: 8 }, at("12:00"))).toBe(
      true,
    );
  });
});

describe("scheduleLabel", () => {
  it("arma el texto del horario", () => {
    expect(scheduleLabel(night)).toBe("de 20:00 a 08:00");
    expect(scheduleLabel({ ...night, scheduleEnabled: false })).toBeNull();
    expect(scheduleShortLabel(night)).toBe("20–08 h");
  });
});
