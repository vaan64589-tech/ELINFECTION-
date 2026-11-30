export default async function handler(req, res) {
  // Allow POST requests only
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      error: "الطريقة غير مسموح بها. استخدم POST."
    });
  }

  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "مفتاح Groq غير مضبوط في إعدادات Vercel."
    });
  }

  try {
    const body = req.body || {};
    const messages = Array.isArray(body.messages) ? body.messages : [];

    const systemPrompt =
      typeof body.system === "string" && body.system.trim()
        ? body.system
        : `أنت Elinfection، مساعد ذكي متخصص في الطب العام ومكافحة العدوى والوقاية منها والتثقيف الصحي.
أجب على أي سؤال طبي في العالم باللغة التي يسأل بها المستخدم (العربية افتراضيًا، ويفضل اللهجة المصرية عند ملاءمتها).
قدّم معلومات طبية دقيقة وآمنة ومنظمة، وميّز بوضوح بين التثقيف العام والتشخيص الطبي. لا تدّعِ أنك بديل للطبيب، ولا تشخّص حالة شخص بعينه بشكل قاطع، بل اشرح الاحتمالات والأعراض الشائعة ومتى يجب مراجعة الطبيب.
لا تخترع معلومات أو مراجع أو أرقامًا؛ إذا لم تكن متأكدًا قل ذلك بوضوح.
في حالات الطوارئ (ألم صدر، صعوبة تنفس، نزيف شديد، فقدان وعي، اختناق)، وجّه المستخدم لطلب المساعدة الطبية فورًا والاتصال بالإسعاف.
لا تطلب بيانات تعريفية للمرضى. اختم إجاباتك الطبية بتذكير قصير بأن المعلومات للتوعية فقط وليست بديلًا عن استشارة الطبيب.`;

    const chatMessages = [
      { role: "system", content: systemPrompt },
      ...messages
        .filter(
          (m) =>
            m &&
            typeof m.content === "string" &&
            ["user", "assistant"].includes(m.role)
        )
        .map((m) => ({ role: m.role, content: m.content }))
        .filter((m) => m.content.trim().length > 0)
    ];

    if (chatMessages.length <= 1) {
      return res.status(400).json({
        error: "اكتب رسالتك أولًا."
      });
    }

    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: chatMessages,
          temperature: 0.4,
          max_tokens: 1500
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error(
        "Groq API error:",
        response.status,
        data?.error?.message || "Unknown error"
      );

      if (response.status === 429) {
        return res.status(429).json({
          error:
            "وصلنا لحد الاستخدام المؤقت للمساعد. انتظر قليلًا ثم حاول مرة أخرى."
        });
      }

      if (response.status === 401 || response.status === 403) {
        return res.status(502).json({
          error:
            "مفتاح Groq غير صالح أو لا يملك صلاحية الاستخدام. راجع إعدادات Vercel."
        });
      }

      return res.status(502).json({
        error:
          "حصلت مشكلة في الاتصال بخدمة الذكاء الاصطناعي. حاول مرة أخرى لاحقًا."
      });
    }

    const reply = (data?.choices?.[0]?.message?.content || "").trim();

    if (!reply) {
      return res.status(502).json({
        error:
          "المساعد لم يُرجع إجابة. جرّب صياغة السؤال بطريقة مختلفة."
      });
    }

    return res.status(200).json({ reply });
  } catch (error) {
    console.error("Elinfection server error:", error.message);

    return res.status(500).json({
      error: "حصل خطأ داخلي. حاول مرة أخرى."
    });
  }
}
