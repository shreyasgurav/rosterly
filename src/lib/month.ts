import { isValidMonth } from "@/engine/dates";

export const DEFAULT_MONTH = process.env.NEXT_PUBLIC_DEFAULT_MONTH || "2027-01";

export function monthParam(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && isValidMonth(v) ? v : DEFAULT_MONTH;
}
