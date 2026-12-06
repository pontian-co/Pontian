import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { FrontierHeader } from "@/components/landing/frontier-header";
import { FrontierShell } from "@/components/landing/frontier-shell";
import { Reveal } from "@/components/landing/reveal";
import { LegalLinks } from "@/components/legal/legal-links";
import { caseModules, CHECKED, creators, findCreator } from "@/lib/education";
import frontier from "@/app/(landing)/frontier.module.css";
import { PlatformDemo } from "./demo";
import { Stage } from "./stage";
import { Upside } from "./upside";
import styles from "./education.module.css";

export const dynamicParams = false;
export const viewport: Viewport = { themeColor: "#080808" };

export function generateStaticParams() {
  return creators.map((creator) => ({ handle: creator.handle }));
}

export async function generateMetadata({ params }: PageProps<"/education/[handle]">): Promise<Metadata> {
  const { handle } = await params;
  const creator = findCreator(handle);
  if (!creator) notFound();
  return {
    title: { absolute: `Built around ${creator.first} | Pontian` },
    description: creator.description,
    // A private pitch for one person, reached by its link only.
    robots: { index: false, follow: false },
    openGraph: { title: `Pontian × ${creator.platform}`, description: creator.description, images: [{ url: "/pontian/frontier-logo.png", width: 2000, height: 2000, alt: "Pontian's three-square mark" }] },
    twitter: { card: "summary", title: `Pontian × ${creator.platform}`, images: ["/pontian/frontier-logo.png"] },
  };
}

const sections = [
  { id: "case", label: "What we did for Scott" },
  { id: "yours", label: "What we would build" },
  { id: "demo", label: "Try a piece of it" },
  { id: "upside", label: "What it could earn" },
  { id: "terms", label: "How we would work" },
];

type ShotProps = { file: string; width: number; height: number; alt: string; caption: string };

// A real capture of Scott's product, opened at full size on click.
function Shot({ file, width, height, alt, caption }: ShotProps) {
  const src = `/education/scott/${file}.jpg`;
  return (
    <figure className={styles.shot}>
      <a href={src} target="_blank" rel="noreferrer" aria-label={`${caption}. Open the full image`}>
        <Image src={src} alt={alt} width={width} height={height} sizes="(max-width: 700px) 100vw, 580px" />
      </a>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

function Lines({ text }: { text: [string, string] }) {
  return <>{text[0]}<br />{text[1]}</>;
}

export default async function EducationPitchPage({ params }: PageProps<"/education/[handle]">) {
  const { handle } = await params;
  const creator = findCreator(handle);
  if (!creator) notFound();
  const labels = { product: creator.today.product, caseModules, modules: creator.modules.map((module) => module.name) };
  const menu = [
    { title: "Pontian home", detail: "Frontier technology partner", href: "/" },
    ...sections.map((section) => ({ title: section.label, detail: `For ${creator.first}`, href: `#${section.id}` })),
    { title: "Talk with us", detail: "A first call", href: "#next" },
  ];

  return (
    <FrontierShell>
      <div className={`${frontier.home} ${styles.page}`}>
        <a className={frontier.skip} href="#content">Skip to content</a>
        <FrontierHeader context="Education" action={{ label: "Talk with us", href: "#next" }} pages={menu} />
        <main id="content">
          <div className={styles.story} data-story>
            <Stage labels={labels} />
            <div className={styles.chapters}>
              <section className={`${styles.chapter} ${styles.opening}`} data-chapter aria-labelledby="pitch-title">
                <div className={styles.openingCopy}>
                  <p className={styles.overline}>Pontian Education / For {creator.name}</p>
                  <h1 id="pitch-title" className={frontier.headline}>
                    <span>Built around</span>
                    <span>{creator.first}.</span>
                  </h1>
                  <p className={styles.lede}>{creator.hero}</p>
                </div>
                <a href="#today" className={frontier.explore}>
                  <ArrowDown size={22} strokeWidth={1.5} aria-hidden="true" />
                  <span>Scroll to see it</span>
                </a>
              </section>

              <section id="today" className={styles.chapter} data-chapter data-side="left" aria-labelledby="today-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>Today</p>
                  <h2 id="today-heading" className={styles.title}><Lines text={creator.today.heading} /></h2>
                  <p>{creator.today.body}</p>
                  <dl className={styles.reach}>
                    {creator.reach.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
                  </dl>
                </div>
              </section>

              <section id="case" className={styles.chapter} data-chapter data-side="right" aria-labelledby="case-one-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>We have done this before / 1 of 3</p>
                  <h2 id="case-one-heading" className={styles.title}>Scott&apos;s SAT Prep.<br />One tutor, one name.</h2>
                  <p>Scott Robinson had what you have: a following, and a way of teaching that students copied. What he sold was himself by the hour, and a course on a platform he rented from someone else.</p>
                  <Shot file="scotts-sat-prep" width={1600} height={1000} alt="The Scott's SAT Prep home page: a photo of Scott, his 1580 SAT score, and a button to book a free call" caption="scottssatprep.com, his tutoring site" />
                </div>
              </section>

              <section className={styles.chapter} data-chapter data-side="left" aria-labelledby="case-two-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>We have done this before / 2 of 3</p>
                  <h2 id="case-two-heading" className={styles.title}>1500 Blueprint.<br />The system takes over.</h2>
                  <p>We built him one platform that he owns: a question bank, practice tests that behave like the real exam, daily drills, weekly live calls and courses, with a free tier that leads to paid plans. Students subscribe to the platform, and its name is no longer his.</p>
                  <div className={styles.shots}>
                    <Shot file="first-drills" width={1265} height={983} alt="The first drills screen: cards for grammar, reading, word scan, vocabulary and math drills" caption="Our first build: a set of drills, June 2026" />
                    <Shot file="blueprint-home" width={1600} height={1000} alt="The 1500 Blueprint home page with a free sign-up button and a countdown to the next SAT" caption="1500blueprint.com today" />
                  </div>
                </div>
              </section>

              <section className={styles.chapter} data-chapter data-side="right" aria-labelledby="case-three-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>We have done this before / 3 of 3</p>
                  <h2 id="case-three-heading" className={styles.title}>PrepBlu.<br />Bigger than one exam.</h2>
                  <p>It is now becoming PrepBlu, a name with no SAT in it. A tutor marketplace matches students with tutors Scott approves, and a separate workspace runs the creators who promote it. A small personal brand became a marketable system with recurring revenue.</p>
                  <Shot file="blueprint-ladder" width={1600} height={1000} alt="The live pricing page with three plans side by side: Free, Core and Max" caption="Free, Core and Max plans on the live platform" />
                </div>
              </section>

              <section id="yours" className={styles.chapter} data-chapter data-side="left" aria-labelledby="yours-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>For {creator.first}</p>
                  <h2 id="yours-heading" className={styles.title}><Lines text={creator.yours.heading} /></h2>
                  <p>{creator.yours.body}</p>
                </div>
              </section>
            </div>
          </div>

          <section className={styles.section} aria-labelledby="modules-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>{creator.platform} / What is in it</p>
                <h2 id="modules-heading" className={styles.title}>Six parts,<br />one login.</h2>
              </div>
              <p>Built for the {creator.exam} and for the way you teach. You own the platform, the content and the students.</p>
            </Reveal>
            <ol className={styles.modules}>
              {creator.modules.map((module, index) => (
                <li key={module.name}>
                  <span>0{index + 1}</span>
                  <h3>{module.name}</h3>
                  <p>{module.detail}</p>
                </li>
              ))}
            </ol>
          </section>

          <section id="demo" className={styles.section} aria-labelledby="demo-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>A working example</p>
                <h2 id="demo-heading" className={styles.title}><Lines text={creator.demo.heading} /></h2>
              </div>
              <p>{creator.demo.body}</p>
            </Reveal>
            <PlatformDemo platform={creator.platform} {...creator.demo} />
            <p className={styles.caption}>A sample question written by Pontian for this page. On the platform every question and explanation is yours.</p>
          </section>

          <section id="upside" className={styles.section} aria-labelledby="upside-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>The upside</p>
                <h2 id="upside-heading" className={styles.title}>Paid once,<br />or paid monthly.</h2>
              </div>
              <p>{creator.upside.body}</p>
            </Reveal>
            <Upside upside={creator.upside} />
            <p className={styles.caption}>An illustration, not a forecast. {creator.upside.basis}</p>

            <div className={styles.market}>
              <div>
                <h3 className={styles.subtitle}><Lines text={creator.market.heading} /></h3>
                <p>{creator.market.body}</p>
              </div>
              <ul>
                {creator.market.rows.map((row) => (
                  <li key={row.name}>
                    <div><strong>{row.name}</strong><span>{row.detail}</span></div>
                    <span>{row.price}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className={styles.caption}>Published prices, checked {CHECKED}.</p>
          </section>

          <section id="terms" className={styles.section} aria-labelledby="terms-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>How we would work</p>
                <h2 id="terms-heading" className={styles.title}>You teach.<br />We build and run it.</h2>
              </div>
              <p>We are a small team that builds software around one business at a time, and stays with it after launch.</p>
            </Reveal>
            <ol className={styles.terms}>
              <li>
                <span>01</span>
                <h3>You bring the teaching</h3>
                <p>Your method, your questions and your voice. The brand, the content and the audience stay yours.</p>
              </li>
              <li>
                <span>02</span>
                <h3>We build the platform</h3>
                <p>Design, engineering, payments and hosting, by the team that built Scott&apos;s. We keep adding to it as your students use it.</p>
              </li>
              <li>
                <span>03</span>
                <h3>We share the result</h3>
                <p>We work for a minority stake in the platform, so we do well only if it does.</p>
              </li>
            </ol>
          </section>

          <section id="next" className={`${frontier.statement} ${styles.close}`} aria-labelledby="next-heading">
            <div className={frontier.statementAccent} aria-hidden="true"><span /><span /><span /></div>
            <h2 id="next-heading" className={frontier.statementText}><Lines text={creator.close} /></h2>
            <div className={styles.closeBody}>
              <p>We will walk through what we built for Scott and sketch what yours could look like. Nothing to prepare.</p>
              <Link href="/contact" className={styles.contact}>Talk with Pontian <ArrowUpRight size={18} strokeWidth={1.5} aria-hidden="true" /></Link>
            </div>
            <details className={styles.sources}>
              <summary>Where the figures on this page come from</summary>
              <ul>
                {creator.sources.map((source) => <li key={source.href}><a href={source.href} target="_blank" rel="noreferrer">{source.label} <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden="true" /></a></li>)}
              </ul>
              <p>Checked {CHECKED}. Tell us if anything is out of date.</p>
            </details>
            <footer className={styles.footer}>
              <Link href="/">Pontian <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" /></Link>
              <span>Prepared for {creator.name}</span>
              <LegalLinks />
            </footer>
          </section>
        </main>
      </div>
    </FrontierShell>
  );
}
