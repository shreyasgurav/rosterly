import { describe, expect, it } from "vitest";
import { CALENDAR_PRESETS, detectPreset, requirement } from "./calendar";
import { weekday, weeksOfMonth } from "./dates";
import { proc } from "./test-utils";

const holidays = new Map([["2027-01-26", "Republic Day"]]);
const sunday = "2027-01-03";
const tuesdayHoliday = "2027-01-26";
const monday = "2027-01-04";

describe("operating calendars", () => {
  it("365-day process runs on Sundays and public holidays", () => {
    const p = proc("cs", "b", { ...CALENDAR_PRESETS.ALL_DAYS });
    expect(requirement(p, sunday, holidays).operates).toBe(true);
    expect(requirement(p, tuesdayHoliday, holidays).operates).toBe(true);
  });

  it("every-day-except-holidays runs Sundays but closes on holidays", () => {
    const p = proc("cs", "b", { ...CALENDAR_PRESETS.NO_HOLIDAYS });
    expect(requirement(p, sunday, holidays).operates).toBe(true);
    const r = requirement(p, tuesdayHoliday, holidays);
    expect(r.operates).toBe(false);
    expect(r.reason).toBe("HOLIDAY_CLOSED");
  });

  it("Sundays-and-holidays-off closes on both", () => {
    const p = proc("cs", "b", { ...CALENDAR_PRESETS.MON_SAT });
    expect(requirement(p, sunday, holidays).reason).toBe("WEEKDAY_CLOSED");
    expect(requirement(p, tuesdayHoliday, holidays).operates).toBe(false);
    expect(requirement(p, monday, holidays)).toMatchObject({ operates: true, minStaff: 1 });
  });

  it("a date rule overrides the pattern (sale day needs 2, audit day closed)", () => {
    const p = proc("cs", "b", { ...CALENDAR_PRESETS.MON_SAT });
    const sale = requirement(p, monday, holidays, { processId: "cs", date: monday, operates: null, minStaff: 2, note: "sale" });
    expect(sale).toMatchObject({ operates: true, minStaff: 2, reason: "OVERRIDE" });
    const closed = requirement(p, monday, holidays, { processId: "cs", date: monday, operates: false, minStaff: null, note: null });
    expect(closed).toMatchObject({ operates: false, minStaff: 0 });
    const sundaySale = requirement(p, sunday, holidays, { processId: "cs", date: sunday, operates: null, minStaff: 2, note: null });
    expect(sundaySale.operates).toBe(true);
  });

  it("detects presets and falls back to CUSTOM", () => {
    expect(detectPreset(CALENDAR_PRESETS.ALL_DAYS)).toBe("ALL_DAYS");
    expect(detectPreset({ operatingWeekdays: [0, 1, 2, 3, 4], operatesOnHolidays: false })).toBe("CUSTOM");
  });
});

describe("dates", () => {
  it("weekday is ISO (Mon = 0, Sun = 6) and time-zone free", () => {
    expect(weekday("2027-01-04")).toBe(0);
    expect(weekday("2027-01-03")).toBe(6);
  });

  it("splits January 2027 into a 3-day leading week and four full weeks", () => {
    const weeks = weeksOfMonth("2027-01");
    expect(weeks.map((w) => w.days.length)).toEqual([3, 7, 7, 7, 7]);
    expect(weeks[0].full).toBe(false);
  });
});
