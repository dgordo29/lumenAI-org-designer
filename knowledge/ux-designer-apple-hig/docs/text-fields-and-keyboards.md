# Text fields and virtual keyboards (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/text-fields
Source: https://developer.apple.com/design/human-interface-guidelines/virtual-keyboards
Source: https://developer.apple.com/design/human-interface-guidelines/writing
Retrieved: 2026-12-11

## Text fields
- A text field is for **small, specific** pieces of text (name, email). For more text use a **text view**.
- **Placeholder hints** help, but they vanish on typing, so also use a **separate label**.
- **Secure fields** for sensitive data such as passwords.
- **Size the field to the expected amount of text**; it signals how much to write.
- **Space multiple fields evenly**, stack them vertically, keep consistent widths.
- **Logical focus order** when tabbing between fields.
- **Validate when it makes sense**: email on leaving the field; user name/password before leaving it.
- **Number formatters** for numeric input; don't assume presentation, which varies by locale.
- Line breaks: clip, wrap or truncate depending on need.
- **Show the keyboard type** that fits the content (iOS, iPadOS, tvOS, visionOS).
- iOS: a **Clear button** at the trailing end; leading end for purpose icons, trailing for extra features.

## Virtual keyboards
- Pick a keyboard that matches the content (numbers, email with "@" and ".", URL, web search…). A
  semantic content type lets the system choose the keyboard and refine corrections.
- Customize the **Return key** label if it clarifies the action (e.g. Search).
- iOS: use the **keyboard layout guide** so the keyboard doesn't cover fields or buttons (Apple shows a
  button hidden behind the keyboard as the failure).
- Controls placed above the keyboard must be relevant to the task; if the rest of the app uses Liquid
  Glass, the accessory bar should too.

## From HIG Writing: hints and errors in fields
- **Label all fields clearly**, and use hint text for format ("name@example.com") or description.
- **Show errors right next to the field** and say how to enter it correctly: "Use only letters for your
  name" beats "Don't use numbers or symbols"; avoid robotic "Invalid name".
- "Choose a password with at least 8 characters" beats "That password is too short."

## What this means for LumenAI
- The business description is long free text, so it's a **text view** (`<textarea>`), sized for about
  6–8 lines, with a visible label ("Describe your business") and a hint showing what helps ("What you do,
  how many people, the tools you use"). The hint is not the label.
- A live character count against the input cap from the security rules, with an inline message *before*
  the limit ("About 200 characters left"), never a hard stop with no warning.
- Validate on submit and on blur, not on each keystroke; the message sits under the field and says what
  to do: "Add a few words about what your team does each day."
- Sign-in email field: email keyboard and `autocomplete` email; Return key labeled to send the link.
  (Web attributes such as `inputmode`/`autocomplete`/`enterkeyhint` are the frontend engineer's to
  confirm on MDN; the HIG requirement is "show the appropriate keyboard type".)
- When the keyboard opens on iPhone, the "Run" button must stay visible above it (HIG keyboard layout
  guide failure case). The frontend engineer should test this with the on-screen keyboard.
- Never ask for credentials to the owner's business tools: the app never connects to customer systems
  (D-02). The only credential field in the product is the sign-in email.
