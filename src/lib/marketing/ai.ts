import "server-only";
import { CURSOR_IMAGE_ONLY_ERROR } from "@/lib/cursor-image";
import type {
  CampaignType,
  MarketingDraft,
  MarketingProductOption,
} from "./types";

export type MarketingTone = "playful" | "polished" | "warm" | "energetic";

export type GenerateMarketingDraftInput = {
  campaignType: CampaignType;
  brief: string;
  offer: string;
  tone: MarketingTone;
  promoCode: string;
  product: MarketingProductOption | null;
  currentDraft: MarketingDraft;
};

export type GeneratedMarketingDraft = {
  draft: MarketingDraft;
  subjectAlternatives: string[];
};

export function isMarketingAiConfigured(): boolean {
  return false;
}

export async function generateMarketingCopy(
  _input: GenerateMarketingDraftInput,
): Promise<GeneratedMarketingDraft> {
  throw new Error(CURSOR_IMAGE_ONLY_ERROR);
}
