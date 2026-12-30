import { longDate } from "./format";

export const periodOf = ({ since, until }: { since: string; until: string }) =>
  since === until ? longDate(since) : `${longDate(since)} to ${longDate(until)}`;
