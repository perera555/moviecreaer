# Voice-over provider recommendation (Phase 7)

Status: **recommendation only. Nothing is connected and no paid voice service is enabled.**
The owner chooses the provider. Then it is added in **Admin → AI providers** (kind `VOICE`), tested and approved, like Runway and Claude.

Checked against official pages on **2026-12-12**. Prices change, so re-check them before approval.

## Comparison

| | ElevenLabs | Microsoft Azure AI Speech | Google Cloud Text-to-Speech |
|---|---|---|---|
| Price (API) | US$0.08 per 1,000 characters (v4 / v3 / Multilingual v2); US$0.04 per 1,000 (Flash / Turbo) | Free tier: 0.5 million characters a month (Neural). **Paid prices did not load on the official page; check them in the Azure pricing calculator.** | Standard/WaveNet US$4 per 1M characters (first 4M a month free); Neural2 US$16 per 1M; Chirp 3 HD US$30 per 1M; Studio US$160 per 1M |
| Commercial use of audio | Yes on paid plans (ToS §1(c)); you keep the rights to the output (§4(c)(ii)). Free plans are **non-commercial**. | **Not yet verified** (product terms not read) | **Not yet verified** (terms not read) |
| Sinhala / Tamil voices | Not listed on the pricing page | **Yes.** Sinhala: si-LK Thilini (F), Sameera (M). Tamil: ta-LK Saranya (F), Kumar (M); ta-IN Pallavi (F), Valluvar (M) | Not confirmed |
| Languages | v4: 90+; Multilingual v2: 29 | Many (Sinhala and Tamil confirmed) | 40+ |
| Voice cloning | Yes; you must have the rights to the voice (ToS §4(b), §4(g)) | Restricted: an approval process, plus a recorded consent statement from the voice owner | "Instant custom voice" is listed (US$60 per 1M); terms not checked |
| Training on your data | May use content to improve services; **opt-out available** in the "Data use" settings; a zero-retention mode exists for the API | Not checked | Not checked |

Sources: elevenlabs.io/pricing/api, elevenlabs.io/terms-of-use, elevenlabs.io/elevenapi-terms, azure.microsoft.com (speech pricing), learn.microsoft.com (speech language support, custom neural voice), cloud.google.com/text-to-speech/pricing and the voice list.

## Recommendation

1. **Main voice-over: ElevenLabs** (paid API plan, not the free plan). It has the most natural English voices for movies and ads, clear commercial-use terms and simple per-character pricing. **Turn on the training opt-out** (or zero-retention mode) before launch.
2. **Sinhala and Tamil: Microsoft Azure AI Speech** as a second voice provider. It is the only one of the three where Sri Lankan Sinhala and Tamil voices were confirmed. Verify Azure's commercial terms and prices before approval.
3. **Voice cloning ("use my own voice"): leave off at launch.** Enable it later only with recorded consent from the voice owner, stored in CINEFORGE's consent records (same rule as the photo-likeness consent).

## What CINEFORGE will do (once you choose)

- A `VoiceAdapter` contract, same pattern as video and writing AI: server-only, the key is stored encrypted in Admin → AI providers, and the provider becomes ACTIVE only after a live connection test.
- Narration lines written by the Creative Director (already saved per scene) are turned into audio per scene. **The customer sees the credit cost and approves it first.**
- Subtitles come from the same narration text (no extra cost).
- Music: a separate decision. Use a licensed music library or an AI music provider with commercial rights; recommended separately in Phase 7.

## Before enabling paid voice

- [ ] Owner picks a provider (or both)
- [ ] Re-check prices and terms on the official pages (Azure prices; Google/Azure terms)
- [ ] Paid API account created and the key added in Admin → AI providers
- [ ] Training opt-out / zero retention set (ElevenLabs)
- [ ] Privacy notice updated to say which providers process customer content
