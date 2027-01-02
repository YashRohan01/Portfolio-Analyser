import { createContext, useContext } from "react";
import type { Id } from "../api/client";
import type { InvestmentDraft } from "../api/voice";

/** What the page with the microphone is about. Anything else can be said there too. */
export type About = "MONEY" | "INVESTMENT";

/** Where somebody started to speak. */
export type Spot = {
  about: About;
  /** On the page of one account, for when no account was named. */
  accountId?: Id;
  /** On the page of one holding, for when no name was heard. */
  fund?: InvestmentDraft["fund"];
  stock?: InvestmentDraft["stock"];
  /** Opens the form to type in instead. */
  onType: () => void;
  /** Called when everything is closed. */
  onDone?: () => void;
};

/** The one chat of Kosh: opens it, or listens first. Nothing where there is none, such as on a server without a model. */
export const AskKosh = createContext<{ open: () => void; listen: (spot: Spot) => void } | null>(null);

export const useAskKosh = () => useContext(AskKosh);
