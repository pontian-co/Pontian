import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUpRight, BadgeCheck, BookOpen, Calculator, CalendarCheck, Check, ClipboardCheck, GraduationCap, LayoutDashboard, Library, Route, Users, Video, type LucideIcon } from "lucide-react";
import { FrontierHeader } from "@/components/landing/frontier-header";
import { FrontierShell } from "@/components/landing/frontier-shell";
import { Reveal } from "@/components/landing/reveal";
import { ScottShowcase } from "@/components/education/scott-showcase";
import { LegalLinks } from "@/components/legal/legal-links";
import { caseModules, CHECKED, creators, findCreator, type ModuleIcon } from "@/lib/education";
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
    openGraph: { title: `Pontian × ${creator.name}`, description: creator.description, images: [{ url: "/pontian/frontier-logo.png", width: 2000, height: 2000, alt: "Pontian's three-square mark" }] },
    twitter: { card: "summary", title: `Pontian × ${creator.name}`, images: ["/pontian/frontier-logo.png"] },
  };
}

const icons: Record<ModuleIcon, LucideIcon> = {
  bank: Library, exam: ClipboardCheck, daily: CalendarCheck, live: Video, notes: BookOpen, tutors: Users,
  path: Route, manager: LayoutDashboard, courses: GraduationCap, tools: Calculator, credits: BadgeCheck,
};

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

export default async function EducationPitchPage({ params }: PageProps<"/education/[handle]">) {
  const { handle } = await params;
  const creator = findCreator(handle);
  if (!creator) notFound();
  const labels = { product: creator.today.product, caseModules, modules: creator.modules.map((module) => module.name) };
  const menu = [
    { title: "Pontian Education", detail: "Platforms for creators who teach", href: "/education" },
    ...sections.map((section) => ({ title: section.label, detail: `For ${creator.first}`, href: `#${section.id}` })),
    { title: "Talk with us", detail: "A first call", href: "#next" },
  ];

  return (
    <FrontierShell>
      <div className={`${frontier.home} ${styles.page}`}>
        <a className={frontier.skip} href="#content">Skip to content</a>
        <FrontierHeader context="Education" home="/education" action={{ label: "Talk with us", href: "#next" }} pages={menu} />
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
                  <span>Scroll to see the plan</span>
                </a>
              </section>

              <section id="today" className={styles.chapter} data-chapter data-side="left" aria-labelledby="today-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>Where you are now</p>
                  <h2 id="today-heading" className={styles.title}>{creator.today.heading}</h2>
                  <p>{creator.today.body}</p>
                  <dl className={styles.reach}>
                    {creator.reach.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
                  </dl>
                </div>
              </section>

              <section id="case" className={styles.chapter} data-chapter data-side="right" aria-labelledby="case-one-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>What we did for Scott / 1 of 3</p>
                  <h2 id="case-one-heading" className={styles.title}>Scott started where you are.</h2>
                  <p>Scott Robinson is an SAT tutor with a following of his own. His business was called Scott&apos;s SAT Prep, and it sold his time by the hour plus a course on a platform he rented from another developer.</p>
                  <Shot file="scotts-sat-prep" width={1600} height={1000} alt="The Scott's SAT Prep home page: a photo of Scott, his 1580 SAT score, and a button to book a free call" caption="scottssatprep.com, his tutoring site" />
                </div>
              </section>

              <section className={styles.chapter} data-chapter data-side="left" aria-labelledby="case-two-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>What we did for Scott / 2 of 3</p>
                  <h2 id="case-two-heading" className={styles.title}>We built him 1500 Blueprint.</h2>
                  <p>We started with a set of drills and kept going. Six months later he owns a platform with 15 areas, from a question bank and full-length tests to weekly live calls. Students join free and upgrade to a monthly plan, and they subscribe to 1500 Blueprint, a name that does not depend on his.</p>
                  <div className={styles.shots}>
                    <Shot file="first-drills" width={1265} height={983} alt="The first drills screen: cards for grammar, reading, word scan, vocabulary and math drills" caption="Our first build: a set of drills, June 2026" />
                    <Shot file="blueprint-home" width={1600} height={1000} alt="The 1500 Blueprint home page with a free sign-up button and a countdown to the next SAT" caption="1500blueprint.com today" />
                  </div>
                  <Link href="/case-studies/1500-blueprint#scott" target="_blank" className={styles.bigLink}>
                    Look at what his platform looks like now <ArrowUpRight size={22} strokeWidth={1.5} aria-hidden="true" />
                  </Link>
                </div>
              </section>

              <section className={styles.chapter} data-chapter data-side="right" aria-labelledby="case-three-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>What we did for Scott / 3 of 3</p>
                  <h2 id="case-three-heading" className={styles.title}>It is growing past the SAT.</h2>
                  <p>The platform is being renamed PrepBlu so it can cover other exams. It has a marketplace where students book tutors Scott has approved, and a separate workspace for the creators who promote it. What began as a personal brand is now a business with recurring monthly revenue, and the platform works without his name on it.</p>
                  <Shot file="blueprint-ladder" width={1600} height={1000} alt="The live pricing page with three plans side by side: Free, Core and Max" caption="Free, Core and Max plans on the live platform" />
                </div>
              </section>

              <section id="yours" className={styles.chapter} data-chapter data-side="left" aria-labelledby="yours-heading">
                <div className={styles.copy}>
                  <p className={styles.overline}>What we would do for you</p>
                  <h2 id="yours-heading" className={styles.title}>{creator.yours.heading}</h2>
                  <p>{creator.yours.body}</p>
                </div>
              </section>
            </div>
          </div>

          {creator.rival && (
            <section id="rival" className={styles.section} aria-labelledby="rival-heading">
              <Reveal className={styles.sectionHeading}>
                <div>
                  <p className={styles.overline}>Today, and what it could be</p>
                  <h2 id="rival-heading" className={styles.title}>{creator.rival.heading}</h2>
                </div>
                <p>{creator.rival.body}</p>
              </Reveal>
              <table className={styles.versus}>
                <thead>
                  <tr>
                    <th scope="col">{creator.rival.plan}</th>
                    <th scope="col">On a platform you own</th>
                  </tr>
                </thead>
                <tbody>
                  {creator.rival.rows.map((row) => (
                    <tr key={row.theirs}>
                      <td>{row.theirs}</td>
                      <td><Check size={16} strokeWidth={2} aria-hidden="true" />{row.yours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className={styles.caption}>{creator.rival.note}</p>
            </section>
          )}

          <ScottShowcase
            overline="What we built for Scott, in full"
            heading="This is how much there is in Scott's platform today."
            lead="Scott started with a tutoring site and a course on a rented platform. Every screen here was built for him since June 2026, and he owns all of it."
          />

          <section className={styles.section} aria-labelledby="modules-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>{creator.platform} / What we would build</p>
                <h2 id="modules-heading" className={styles.title}>{creator.build.heading}</h2>
              </div>
              <p>{creator.build.body}</p>
            </Reveal>
            <ol className={styles.modules}>
              {creator.modules.map((module, index) => {
                const Icon = icons[module.icon];
                return (
                  <li key={module.name}>
                    <div className={styles.moduleTop}><span>0{index + 1}</span><Icon size={22} strokeWidth={1.5} aria-hidden="true" /></div>
                    <h3>{module.name}</h3>
                    <p>{module.detail}</p>
                  </li>
                );
              })}
            </ol>
          </section>

          <section id="demo" className={styles.section} aria-labelledby="demo-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>A working example</p>
                <h2 id="demo-heading" className={styles.title}>{creator.demo.heading}</h2>
              </div>
              <p>{creator.demo.body}</p>
            </Reveal>
            <PlatformDemo platform={creator.platform} demo={creator.demo} />
            <p className={styles.caption}>{creator.demo.caption}</p>
          </section>

          <section id="upside" className={styles.section} aria-labelledby="upside-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>What it could earn</p>
                <h2 id="upside-heading" className={styles.title}>{creator.upside.heading}</h2>
              </div>
              <p>{creator.upside.body}</p>
            </Reveal>
            <Upside model={creator.upside.model} />
            <p className={styles.caption}>These figures are an example and we are not forecasting your revenue. {creator.upside.basis}</p>

            {creator.market && (
              <>
                <div className={styles.market}>
                  <div>
                    <h3 className={styles.subtitle}>{creator.market.heading}</h3>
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
              </>
            )}
          </section>

          <section id="terms" className={styles.section} aria-labelledby="terms-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>The offer</p>
                <h2 id="terms-heading" className={styles.title}>What each of us does.</h2>
              </div>
              <p>Pontian is a small software team. We build for one business at a time and keep working on it after launch, which is how Scott&apos;s platform got to where it is.</p>
            </Reveal>
            <ol className={styles.terms}>
              <li>
                <span>01</span>
                <h3>You teach</h3>
                <p>{creator.yourPart}</p>
              </li>
              <li>
                <span>02</span>
                <h3>We build and run it</h3>
                <p>We design and build the platform, set up payments and keep it online. We also bring what we learned growing Scott&apos;s: the free tier, the paywalls, onboarding and email.</p>
              </li>
              <li>
                <span>03</span>
                <h3>We are paid in equity</h3>
                <p>Our pay is a minority stake in the platform, so we earn when it earns. You keep the majority.</p>
              </li>
            </ol>
          </section>

          <section id="next" className={`${frontier.statement} ${styles.close}`} aria-labelledby="next-heading">
            <div className={frontier.statementAccent} aria-hidden="true"><span /><span /><span /></div>
            <h2 id="next-heading" className={frontier.statementText}>{creator.close}</h2>
            <div className={styles.closeBody}>
              <p>We will walk you through what we built for Scott and sketch what yours could look like. You do not need to prepare anything.</p>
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
              <Link href="/education">Pontian Education <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" /></Link>
              <span>Prepared for {creator.name}</span>
              <LegalLinks />
            </footer>
          </section>
        </main>
      </div>
    </FrontierShell>
  );
}
