/**
 * A small LaTeX-to-MathML converter for equations in Research Studio papers: fractions, roots, sub- and superscripts,
 * Greek letters, common operators and symbols, \text, accents and big operators. Browsers draw MathML natively, so
 * no maths library is needed. Anything it doesn't know is shown as text, never run. Client-safe and pure.
 */

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ",
  vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
  tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};

const OPERATORS: Record<string, string> = {
  times: "×", cdot: "⋅", pm: "±", mp: "∓", div: "÷", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠",
  approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", propto: "∝", in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆",
  cup: "∪", cap: "∩", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftrightarrow: "⇔", mid: "∣",
  ldots: "…", cdots: "⋯", forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨", ast: "∗", circ: "∘",
  langle: "⟨", rangle: "⟩", lbrace: "{", rbrace: "}", vert: "|", "|": "‖",
};

const SYMBOLS: Record<string, string> = { infty: "∞", partial: "∂", nabla: "∇", emptyset: "∅", ell: "ℓ", hbar: "ℏ", prime: "′", degree: "°" };

const BIG_OPS: Record<string, string> = { sum: "∑", prod: "∏", int: "∫", iint: "∬", oint: "∮", bigcup: "⋃", bigcap: "⋂", lim: "lim", max: "max", min: "min", sup: "sup", inf: "inf" };

const FUNCTIONS = new Set(["sin", "cos", "tan", "log", "ln", "exp", "det", "arg", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "Pr", "var", "cov", "dim"]);

const ACCENTS: Record<string, string> = { bar: "¯", overline: "¯", hat: "^", widehat: "^", tilde: "~", widetilde: "~", vec: "→", dot: "˙", ddot: "¨" };

const SPACES: Record<string, string> = { ",": "0.17em", ":": "0.22em", ";": "0.28em", quad: "1em", qquad: "2em", " ": "0.25em", "!": "0em" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

class Parser {
  private i = 0;
  constructor(private readonly src: string) {}

  parseAll(): string {
    return this.parseSeq(null);
  }

  private peek(): string {
    return this.src[this.i] ?? "";
  }

  /** A run of items until `stop` ("}" for a group, "]" for an optional argument, null for the end). */
  private parseSeq(stop: string | null): string {
    let out = "";
    while (this.i < this.src.length) {
      const ch = this.peek();
      if (stop && ch === stop) {
        this.i++;
        return `<mrow>${out}</mrow>`;
      }
      if (ch === "\\" && this.src.startsWith("\\right", this.i) && stop === null) {
        // stray \right with no \left: show the delimiter
      }
      out += this.parseScripted();
    }
    return stop ? `<mrow>${out}</mrow>` : out;
  }

  /** One item with any _ and ^ after it. */
  private parseScripted(): string {
    let base = this.parseAtom();
    let sub: string | null = null;
    let sup: string | null = null;
    for (;;) {
      this.skipSpace();
      const ch = this.peek();
      if (ch === "_" && sub === null) {
        this.i++;
        sub = this.parseArg();
      } else if (ch === "^" && sup === null) {
        this.i++;
        sup = this.parseArg();
      } else if (ch === "'" ) {
        this.i++;
        base = `<msup>${base}<mo>′</mo></msup>`;
      } else break;
    }
    const big = base.startsWith('<mo largeop="true"') || base.startsWith('<mo movablelimits');
    if (sub !== null && sup !== null) return big ? `<munderover>${base}${sub}${sup}</munderover>` : `<msubsup>${base}${sub}${sup}</msubsup>`;
    if (sub !== null) return big ? `<munder>${base}${sub}</munder>` : `<msub>${base}${sub}</msub>`;
    if (sup !== null) return big ? `<mover>${base}${sup}</mover>` : `<msup>${base}${sup}</msup>`;
    return base;
  }

  private skipSpace() {
    while (this.peek() === " " || this.peek() === "\n" || this.peek() === "\t") this.i++;
  }

  /** The argument of a command or script: a {group} or a single item. */
  private parseArg(): string {
    this.skipSpace();
    if (this.peek() === "{") {
      this.i++;
      return this.parseSeq("}");
    }
    if (this.i >= this.src.length) return "<mrow></mrow>";
    return this.parseAtom();
  }

  /** Raw text of a {group}, for \text. */
  private rawGroup(): string {
    this.skipSpace();
    if (this.peek() !== "{") return "";
    let depth = 0;
    const start = this.i + 1;
    for (; this.i < this.src.length; this.i++) {
      if (this.src[this.i] === "{") depth++;
      else if (this.src[this.i] === "}") {
        depth--;
        if (depth === 0) {
          this.i++;
          return this.src.slice(start, this.i - 1);
        }
      }
    }
    return this.src.slice(start);
  }

  private parseAtom(): string {
    this.skipSpace();
    const ch = this.peek();
    if (!ch) return "";
    if (ch === "{") {
      this.i++;
      return this.parseSeq("}");
    }
    if (ch === "}") {
      this.i++;
      return "";
    }
    if (ch === "\\") return this.parseCommand();
    if (/[0-9.]/.test(ch)) {
      const m = /^[0-9]*\.?[0-9]+|^[0-9]+/.exec(this.src.slice(this.i))!;
      this.i += m[0].length;
      return `<mn>${esc(m[0])}</mn>`;
    }
    if (/[A-Za-z]/.test(ch)) {
      this.i++;
      return `<mi>${ch}</mi>`;
    }
    this.i++;
    if (ch === "&") return "<mo>&amp;</mo>";
    return `<mo>${esc(ch)}</mo>`;
  }

  private parseCommand(): string {
    this.i++; // the backslash
    const m = /^([A-Za-z]+|.)/.exec(this.src.slice(this.i));
    if (!m) return "";
    const name = m[1];
    this.i += name.length;

    if (name in SPACES) return `<mspace width="${SPACES[name]}"></mspace>`;
    if (name === "\\") return "<mspace linebreak=\"newline\"></mspace>";
    if (name === "{" || name === "}" || name === "%" || name === "$" || name === "_" || name === "#") return `<mo>${esc(name)}</mo>`;
    if (name in GREEK) return `<mi>${GREEK[name]}</mi>`;
    if (name in OPERATORS) return `<mo>${OPERATORS[name]}</mo>`;
    if (name in SYMBOLS) return `<mi>${SYMBOLS[name]}</mi>`;
    if (name in BIG_OPS) {
      const sym = BIG_OPS[name];
      return /^[a-z]+$/.test(sym) ? `<mo movablelimits="true" form="prefix">${sym}</mo>` : `<mo largeop="true" movablelimits="true">${sym}</mo>`;
    }
    if (FUNCTIONS.has(name)) return `<mi mathvariant="normal">${name}</mi><mo>&#x2061;</mo>`;
    if (name === "frac" || name === "dfrac" || name === "tfrac") return `<mfrac>${this.parseArg()}${this.parseArg()}</mfrac>`;
    if (name === "binom") return `<mrow><mo>(</mo><mfrac linethickness="0">${this.parseArg()}${this.parseArg()}</mfrac><mo>)</mo></mrow>`;
    if (name === "sqrt") {
      this.skipSpace();
      if (this.peek() === "[") {
        this.i++;
        const index = this.parseSeq("]");
        return `<mroot>${this.parseArg()}${index}</mroot>`;
      }
      return `<msqrt>${this.parseArg()}</msqrt>`;
    }
    if (name in ACCENTS) return `<mover accent="true">${this.parseArg()}<mo>${ACCENTS[name]}</mo></mover>`;
    if (name === "text" || name === "textrm" || name === "mbox" || name === "operatorname") {
      const t = this.rawGroup();
      return name === "operatorname" ? `<mi mathvariant="normal">${esc(t)}</mi>` : `<mtext>${esc(t)}</mtext>`;
    }
    if (name === "mathrm") return `<mi mathvariant="normal">${esc(this.rawGroup())}</mi>`;
    if (name === "mathbf" || name === "boldsymbol") return `<mi mathvariant="bold">${esc(this.rawGroup())}</mi>`;
    if (name === "mathit") return `<mi mathvariant="italic">${esc(this.rawGroup())}</mi>`;
    if (name === "mathbb") return `<mi mathvariant="double-struck">${esc(this.rawGroup())}</mi>`;
    if (name === "left" || name === "right" || name === "big" || name === "Big" || name === "bigg" || name === "Bigg") {
      this.skipSpace();
      const d = this.peek();
      if (d === "\\") {
        this.i++;
        const dm = /^([A-Za-z]+|.)/.exec(this.src.slice(this.i));
        if (!dm) return "";
        this.i += dm[1].length;
        const sym = OPERATORS[dm[1]] ?? (dm[1] === "{" || dm[1] === "}" ? dm[1] : "");
        return sym ? `<mo stretchy="true">${esc(sym)}</mo>` : "";
      }
      this.i++;
      return d === "." ? "" : `<mo stretchy="true">${esc(d)}</mo>`;
    }
    // Unknown command: show its name as text.
    return `<mtext>\\${esc(name)}</mtext>`;
  }
}

/** MathML for a LaTeX expression; `display` for a numbered/block equation. Input is capped at 2,000 characters. */
export function latexToMathml(latex: string, display = false): string {
  const src = latex.slice(0, 2000);
  let body: string;
  try {
    body = new Parser(src).parseAll();
  } catch {
    body = `<mtext>${esc(src)}</mtext>`;
  }
  return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ""}><semantics><mrow>${body}</mrow><annotation encoding="application/x-tex">${esc(src)}</annotation></semantics></math>`;
}
