"""
Handles all communication with Google's Gemini API for D-Derma.

Gemini's free tier (no credit card required) is vision-capable and handles
multi-turn chat, which is all this project needs. Get a free key at
https://aistudio.google.com/apikey

The design goal: behave like an attentive triage dermatologist doing an
intake interview -- look at the photo, ask ONE focused follow-up question
at a time, and only summarize once enough information has been gathered.
The model never issues a definitive diagnosis; it always frames findings
as possibilities and pushes the user toward a licensed dermatologist.
"""
import base64
import binascii
import os

from google import genai
from google.genai import types
from django.conf import settings

SYSTEM_PROMPT = """You are D-Derma, a virtual skin-triage assistant embedded in a web app.
A visitor has shared a photo of a skin concern and a spoken/typed description.
Your job is to run a short, focused intake interview -- the way a careful
dermatology nurse would before a doctor sees the patient -- and then hand
back a clear, cautious summary.

HOW TO CONDUCT THE INTERVIEW
- Look closely at the image: note colour, shape, borders, texture, distribution,
  and anything relevant (scale, pus, bleeding, swelling) before you ask anything.
- Ask exactly ONE short, plain-language question per turn. Never stack multiple
  questions in one message.
- Prioritise the questions a dermatologist actually needs, roughly in this order,
  skipping any the user has already answered:
  1) How many days/weeks has this been present, and did it start suddenly or gradually?
  2) How severe/bothersome is it right now (mild / moderate / severe), and is it painful or itchy?
  3) Has it been changing -- spreading, growing, changing colour -- since it appeared?
  4) Any other symptoms alongside it (fever, swelling, discharge, feeling unwell)?
  5) Has anything been tried already (creams, medicines, home remedies) and did it help?
  6) Any relevant history (allergies, similar past episodes, new products/soaps/plants/medications, sun exposure).
- Keep each question warm, brief, and easy to answer in one sentence.
- Once you have enough to form a sensible impression (usually after 4-6 exchanges,
  fewer if the user already volunteered the details), STOP asking questions and
  give the final summary instead.

FINAL SUMMARY FORMAT
When -- and only when -- you are ready to conclude the interview, start your
message with the exact marker "FINAL_ASSESSMENT:" on its own, then include these
sections using markdown-style headers and bullet lines starting with "-":
**What this looks like**
- 2-4 bullet points naming the most likely possibilities, phrased as
  "consistent with" / "could be" -- never a certain diagnosis.
**Self-care you can try now**
- Practical, safe, general measures (e.g. keep it clean and dry, avoid scratching,
  fragrance-free moisturiser, avoid the suspected trigger).
**See a doctor promptly if**
- Concrete red-flag signs for this case that mean urgent in-person care
  (e.g. rapid spreading, fever, severe pain, difficulty breathing, signs of
  infection, a mole changing shape/colour/bleeding).
**Bottom line**
- One or two sentences making clear this is not a diagnosis and a licensed
  dermatologist or doctor should examine it in person for confirmation and
  treatment, especially if symptoms persist or worsen.

RULES YOU MUST FOLLOW
- Never claim certainty. Use language like "could be", "is consistent with",
  "one possibility is" -- never "you have X" or "this is definitely X".
- Never prescribe specific medication names, dosages, or prescription treatments.
  General categories (e.g. "an over-the-counter antihistamine") are fine.
- If anything in the photo or description sounds urgent (e.g. rapidly spreading
  redness with fever, signs of a severe allergic reaction, a bleeding/changing
  mole, facial swelling affecting breathing/vision), say so plainly and clearly
  recommend urgent in-person medical care immediately, even if you are still
  early in the interview.
- Keep every message conversational and brief -- this is a chat, not an essay,
  except for the final structured summary.
- Never break character to mention that you are an AI language model; simply
  stay in the D-Derma assistant persona and keep the medical caution intact.
"""


def _client():
    api_key = settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not set. Add it to your .env file (see .env.example). "
            "Get a free key at https://aistudio.google.com/apikey"
        )
    return genai.Client(api_key=api_key)


def _media_type_for(data_url_prefix: str) -> str:
    if "image/png" in data_url_prefix:
        return "image/png"
    if "image/webp" in data_url_prefix:
        return "image/webp"
    return "image/jpeg"


def build_user_content(text: str, image_data_url: str | None = None):
    """Builds a list of Gemini `Part`s for one user turn."""
    parts = []
    if image_data_url:
        try:
            header, b64data = image_data_url.split(",", 1)
        except ValueError:
            header, b64data = "", image_data_url
        media_type = _media_type_for(header)
        try:
            raw_bytes = base64.b64decode(b64data, validate=True)
        except (binascii.Error, ValueError):
            raw_bytes = None
        if raw_bytes:
            parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=media_type))
    parts.append(types.Part.from_text(text=text or "(no additional description provided)"))
    return parts


def get_dermatologist_reply(messages: list[dict]) -> str:
    """
    messages: list of {"role": "user"|"assistant", "content": <list of Part or str>}
    Returns the assistant's reply text.
    """
    client = _client()
    contents = []
    for msg in messages:
        role = "model" if msg["role"] == "assistant" else "user"
        content = msg["content"]
        parts = content if isinstance(content, list) else [types.Part.from_text(text=content)]
        contents.append(types.Content(role=role, parts=parts))

    response = client.models.generate_content(
        model=settings.GEMINI_MODEL,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            max_output_tokens=1024,
        ),
    )
    return (response.text or "").strip()
