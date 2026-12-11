import type {
  Assignment,
  Brand,
  DayRule,
  Employee,
  Holiday,
  Leave,
  PlanningInput,
  Pod,
  Process,
} from "@/engine/types";

/**
 * Demo dataset: 36 people, 6 pods, 25 fictional brands (20 single-person, 5 team brands).
 *
 * Deliberately realistic, including the hard cases:
 * - 6 single-person brands run 365 days. 4 have a backup buddy; Urban Paws and
 *   Bloom Basket deliberately have none, so the feasibility check has something to catch.
 * - Brands mix calendars (e.g. CS 365 days while NDR runs Mon to Sat).
 * - Processes that need 2 people (Aqua Pure CS, Lumen Lights CS, Saffron Threads NDR)
 *   and sale days that raise headcount (Chai Culture, Kesar Kitchen).
 * - Backups whose own brand is closed on Sundays, so the planner has to line up offs.
 * - Approved leave on a single-person brand with no backup (Glowleaf, 18 to 19 Jan),
 *   and pending leave to demo change handling (Ravi on 20 Jan).
 * All brand and person names are made up.
 */

export const DEMO_MONTH = "2027-01";

const ALL_DAYS = { operatingWeekdays: [0, 1, 2, 3, 4, 5, 6], operatesOnHolidays: true };
const DAILY_NO_HOL = { operatingWeekdays: [0, 1, 2, 3, 4, 5, 6], operatesOnHolidays: false };
const MON_SAT = { operatingWeekdays: [0, 1, 2, 3, 4, 5], operatesOnHolidays: false };
const MON_FRI = { operatingWeekdays: [0, 1, 2, 3, 4], operatesOnHolidays: false };

type Cal = typeof ALL_DAYS;

// [id, name, pod, preferred off weekdays]
const PEOPLE: [string, string, string, number[]][] = [
  // Pod Alpha
  ["rohan", "Rohan Mehta", "alpha", []],
  ["asha", "Asha Patil", "alpha", []],
  ["ravi", "Ravi Kumar", "alpha", [6]],
  ["sneha", "Sneha Iyer", "alpha", []],
  ["imran", "Imran Shaikh", "alpha", [6]],
  ["pooja", "Pooja Nair", "alpha", [6]],
  // Pod Beta
  ["kavya", "Kavya Reddy", "beta", []],
  ["arjun", "Arjun Desai", "beta", []],
  ["meera", "Meera Joshi", "beta", [6]],
  ["vikram", "Vikram Singh", "beta", []],
  ["nisha", "Nisha Gupta", "beta", []],
  ["farhan", "Farhan Khan", "beta", []],
  // Pod Gamma
  ["siddharth", "Siddharth Rao", "gamma", []],
  ["ananya", "Ananya Kulkarni", "gamma", []],
  ["rahul", "Rahul Verma", "gamma", []],
  ["divya", "Divya Menon", "gamma", []],
  ["karan", "Karan Malhotra", "gamma", [2]],
  ["zoya", "Zoya Ansari", "gamma", [4]],
  // Pod Delta
  ["priya", "Priya Sharma", "delta", []],
  ["aditya", "Aditya Bhat", "delta", [5]],
  ["neha", "Neha Kapoor", "delta", []],
  ["sameer", "Sameer Pawar", "delta", []],
  ["ishita", "Ishita Das", "delta", []],
  ["manish", "Manish Yadav", "delta", []],
  // Pod Epsilon
  ["amit", "Amit Chavan", "epsilon", []],
  ["riya", "Riya Shah", "epsilon", [0]],
  ["tanvi", "Tanvi More", "epsilon", []],
  ["kunal", "Kunal Jain", "epsilon", []],
  ["swati", "Swati Mishra", "epsilon", []],
  ["yash", "Yash Thakur", "epsilon", []],
  // Pod Zeta
  ["deepa", "Deepa Krishnan", "zeta", []],
  ["harsh", "Harsh Vora", "zeta", [6]],
  ["simran", "Simran Kaur", "zeta", []],
  ["omkar", "Omkar Sawant", "zeta", []],
  ["lakshmi", "Lakshmi Pillai", "zeta", []],
  ["nikhil", "Nikhil Bansal", "zeta", []],
];

const PODS: [string, string, string][] = [
  ["alpha", "Pod Alpha", "rohan"],
  ["beta", "Pod Beta", "kavya"],
  ["gamma", "Pod Gamma", "siddharth"],
  ["delta", "Pod Delta", "priya"],
  ["epsilon", "Pod Epsilon", "amit"],
  ["zeta", "Pod Zeta", "deepa"],
];

// [process name, calendar, min staff, primaries, backups]
type P = [string, Cal, number, string[], string[]];
// [brand id, brand name, processes]
const BRANDS: [string, string, P[]][] = [
  // Pod Alpha
  ["zenfit", "Zenfit Active", [
    ["CS", ALL_DAYS, 1, ["ravi"], ["sneha"]],
    ["NDR", MON_SAT, 1, ["ravi"], ["sneha"]],
  ]],
  ["glowleaf", "Glowleaf Skincare", [
    ["CS", MON_SAT, 1, ["asha"], []],
    ["ACC", MON_SAT, 1, ["asha"], []],
  ]],
  ["chai", "Chai Culture", [
    ["CS", ALL_DAYS, 1, ["imran", "pooja"], []],
    ["NDR", MON_SAT, 1, ["sneha"], []],
    ["Retention", MON_FRI, 1, ["sneha"], []],
  ]],
  ["kora", "Kora Home", [
    ["CS", MON_SAT, 1, ["rohan"], []],
    ["Order Support", MON_SAT, 1, ["rohan"], []],
  ]],
  // Pod Beta
  ["mitti", "Mitti Organics", [
    ["CS", DAILY_NO_HOL, 1, ["arjun"], ["nisha"]],
    ["ACC", MON_SAT, 1, ["arjun"], ["nisha"]],
  ]],
  ["urbanpaws", "Urban Paws", [
    ["CS", ALL_DAYS, 1, ["meera"], []],
    ["Retention", MON_SAT, 1, ["meera"], []],
  ]],
  ["nimbu", "Nimbu Naturals", [
    ["CS", MON_SAT, 1, ["vikram"], []],
    ["NDR", MON_SAT, 1, ["vikram"], []],
  ]],
  ["saffron", "Saffron Threads", [
    ["CS", MON_SAT, 1, ["nisha"], ["kavya"]],
    ["ACC", MON_SAT, 1, ["nisha"], ["kavya"]],
    ["NDR", MON_SAT, 2, ["nisha", "farhan"], ["kavya"]],
    ["Order Support", MON_SAT, 1, ["farhan"], ["kavya"]],
  ]],
  // Pod Gamma
  ["brewbuddy", "BrewBuddy Coffee", [
    ["CS", ALL_DAYS, 1, ["ananya"], ["divya"]],
    ["ACC", ALL_DAYS, 1, ["ananya"], ["divya"]],
    ["Retention", MON_SAT, 1, ["ananya"], ["divya"]],
  ]],
  ["tinytoes", "Tiny Toes", [
    ["CS", MON_SAT, 1, ["rahul"], []],
    ["NDR", MON_SAT, 1, ["rahul"], []],
  ]],
  ["pedal", "Pedal Street", [
    ["CS", MON_SAT, 1, ["divya"], []],
    ["Order Support", MON_SAT, 1, ["divya"], []],
  ]],
  ["lumen", "Lumen Lights", [
    ["CS", ALL_DAYS, 2, ["karan", "zoya"], ["siddharth"]],
    ["NDR", DAILY_NO_HOL, 1, ["karan"], ["zoya"]],
    ["ACC", MON_SAT, 1, ["zoya"], ["karan"]],
  ]],
  ["haldi", "Haldi & Co", [["CS", MON_SAT, 1, ["siddharth"], []]]],
  // Pod Delta
  ["bloom", "Bloom Basket", [
    ["CS", ALL_DAYS, 1, ["aditya"], []],
    ["NDR", ALL_DAYS, 1, ["aditya"], []],
  ]],
  ["nomad", "Nomad Bags", [
    ["CS", MON_SAT, 1, ["neha"], []],
    ["ACC", MON_SAT, 1, ["neha"], []],
    ["Retention", MON_SAT, 1, ["neha"], []],
  ]],
  ["crunchy", "Crunchy Bites", [["CS", MON_SAT, 1, ["neha"], []]]],
  ["aqua", "Aqua Pure", [
    ["CS", DAILY_NO_HOL, 2, ["sameer", "ishita"], ["priya"]],
    ["NDR", MON_SAT, 1, ["manish"], []],
    ["Order Support", MON_SAT, 1, ["manish"], []],
  ]],
  // Pod Epsilon
  ["velvet", "Velvet Vibe", [
    ["CS", ALL_DAYS, 1, ["riya"], ["yash"]],
    ["Retention", MON_FRI, 1, ["riya"], ["yash"]],
  ]],
  ["sprout", "Sprout Kids", [
    ["CS", MON_SAT, 1, ["tanvi"], ["amit"]],
    ["ACC", MON_SAT, 1, ["tanvi"], ["amit"]],
  ]],
  ["denim", "Desi Denim", [
    ["CS", MON_SAT, 1, ["kunal"], []],
    ["NDR", MON_SAT, 1, ["kunal"], []],
    ["Order Support", MON_SAT, 1, ["kunal"], []],
  ]],
  ["rasa", "Rasa Foods", [
    ["CS", MON_SAT, 1, ["swati"], []],
    ["Retention", MON_SAT, 1, ["swati"], []],
  ]],
  // Pod Zeta
  ["gully", "Gully Sneakers", [
    ["CS", ALL_DAYS, 1, ["harsh"], ["lakshmi"]],
    ["ACC", MON_SAT, 1, ["harsh"], ["lakshmi"]],
  ]],
  ["moonlit", "Moonlit Candles", [
    ["CS", MON_SAT, 1, ["simran"], []],
    ["Retention", MON_SAT, 1, ["simran"], []],
  ]],
  ["petpal", "PetPal Kitchen", [
    ["CS", MON_SAT, 1, ["omkar"], []],
    ["NDR", MON_SAT, 1, ["omkar"], []],
  ]],
  ["kesar", "Kesar Kitchen", [
    ["CS", ALL_DAYS, 1, ["lakshmi", "nikhil"], ["deepa"]],
    ["NDR", MON_SAT, 1, ["nikhil"], ["deepa"]],
  ]],
];

const HOLIDAYS: Holiday[] = [
  { date: "2026-12-25", name: "Christmas" },
  { date: "2027-01-14", name: "Makar Sankranti" },
  { date: "2027-01-26", name: "Republic Day" },
  { date: "2027-03-22", name: "Holi" },
  { date: "2027-05-01", name: "Maharashtra Day" },
  { date: "2027-08-15", name: "Independence Day" },
  { date: "2027-10-02", name: "Gandhi Jayanti" },
];

// [id, person, start, end, type, status]
const LEAVES: [string, string, string, string, Leave["type"], Leave["status"]][] = [
  ["lv_asha", "asha", "2027-01-18", "2027-01-19", "PLANNED", "APPROVED"],
  ["lv_pooja", "pooja", "2027-01-11", "2027-01-13", "PLANNED", "APPROVED"],
  ["lv_karan", "karan", "2027-01-05", "2027-01-05", "SICK", "APPROVED"],
  ["lv_neha", "neha", "2027-01-08", "2027-01-08", "COMP_OFF", "APPROVED"],
  ["lv_tanvi", "tanvi", "2027-01-28", "2027-01-29", "PLANNED", "APPROVED"],
  ["lv_ravi", "ravi", "2027-01-20", "2027-01-20", "PLANNED", "PENDING"],
  ["lv_meera", "meera", "2027-01-15", "2027-01-15", "PLANNED", "PENDING"],
];

// [brand, process, date, operates, minStaff, note]
const DAY_RULES: [string, string, string, boolean | null, number | null, string][] = [
  ["chai", "CS", "2027-01-24", null, 2, "Republic Day sale"],
  ["chai", "CS", "2027-01-25", null, 2, "Republic Day sale"],
  ["chai", "CS", "2027-01-26", null, 2, "Republic Day sale"],
  ["kesar", "CS", "2027-01-30", null, 2, "Weekend combo sale"],
  ["kesar", "CS", "2027-01-31", null, 2, "Weekend combo sale"],
  ["kora", "Order Support", "2027-01-02", false, null, "Warehouse stock audit"],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_");
export const processId = (brand: string, name: string) => `prc_${brand}_${slug(name)}`;

export interface DemoData {
  pods: Pod[];
  employees: Employee[];
  brands: Brand[];
  processes: Process[];
  assignments: Assignment[];
  holidays: Holiday[];
  leaves: Leave[];
  dayRules: DayRule[];
}

export function demoData(): DemoData {
  const pods: Pod[] = PODS.map(([id, name, lead]) => ({ id: `pod_${id}`, name, leadId: `emp_${lead}` }));
  const employees: Employee[] = PEOPLE.map(([id, name, pod, prefs], i) => ({
    id: `emp_${id}`,
    code: `EMP-${String(i + 1).padStart(3, "0")}`,
    name,
    podId: `pod_${pod}`,
    weeklyOffsPerWeek: 1,
    maxConsecutiveWorkDays: 6,
    preferredOffWeekdays: prefs,
    active: true,
  }));
  const brands: Brand[] = BRANDS.map(([id, name]) => ({ id: `brd_${id}`, name, active: true }));
  const processes: Process[] = [];
  const assignments: Assignment[] = [];
  for (const [bid, , procs] of BRANDS) {
    for (const [name, cal, minStaff, primaries, backups] of procs) {
      const pid = processId(bid, name);
      processes.push({ id: pid, brandId: `brd_${bid}`, name, ...cal, operatingWeekdays: [...cal.operatingWeekdays], minStaff, active: true });
      for (const e of primaries) assignments.push({ employeeId: `emp_${e}`, processId: pid, role: "PRIMARY" });
      for (const e of backups) assignments.push({ employeeId: `emp_${e}`, processId: pid, role: "BACKUP" });
    }
  }
  return {
    pods,
    employees,
    brands,
    processes,
    assignments,
    holidays: HOLIDAYS.map((h) => ({ ...h })),
    leaves: LEAVES.map(([id, e, startDate, endDate, type, status]) => ({ id, employeeId: `emp_${e}`, startDate, endDate, type, status })),
    dayRules: DAY_RULES.map(([b, p, date, operates, minStaff, note]) => ({ processId: processId(b, p), date, operates, minStaff, note })),
  };
}

export function demoInput(month = DEMO_MONTH): PlanningInput {
  return { month, ...demoData() };
}
