// The model behind sentences a visitor types. Any key for the Gemini API works, the free one too.
const MODEL = process.env.MODEL ?? 'gemini-3.8-flash', BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
export const ready = !!process.env.GEMINI_API_KEY;
export async function json(prompt) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE}/${MODEL}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } } }) });
    if (res.ok) return JSON.parse((await res.json()).candidates[0].content.parts.filter((p) => !p.thought).map((p) => p.text ?? '').join(''));
    if (attempt === 3 || ![429, 500, 503].includes(res.status)) throw new Error(`The model answered ${res.status}`);
    await new Promise((ok) => setTimeout(ok, 1500 * attempt));
  }
}
