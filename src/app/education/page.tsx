import type { Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { ScottShowcase } from "@/components/education/scott-showcase";
import { FrontierHeader } from "@/components/landing/frontier-header";
import { FrontierShell } from "@/components/landing/frontier-shell";
import { Reveal } from "@/components/landing/reveal";
import { LegalLinks } from "@/components/legal/legal-links";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbNode, graph, pageMetadata } from "@/lib/seo";
import frontier from "@/app/(landing)/frontier.module.css";
import styles from "./[handle]/education.module.css";

export const viewport: Viewport = { themeColor: "#080808" };

export const metadata = pageMetadata({
  title: "Pontian Education",
  description: "Pontian builds and runs subscription learning platforms for creators who teach, in exchange for a minority stake. See what we built for Scott Robinson's SAT business.",
  path: "/education",
  socialTitle: "Pontian Education: platforms for creators who teach",
});

const menu = [
  { title: "Who it is for", detail: "Creators who teach", href: "#who" },
  { title: "What we did for Scott", detail: "From tutor to platform", href: "#stages" },
  { title: "Scott's platform today", detail: "Every area, with screens", href: "#scott" },
  { title: "The offer", detail: "What each of us does", href: "#offer" },
  { title: "Talk with us", detail: "A first call", href: "/contact" },
  { title: "Pontian home", detail: "Our work with operating businesses", href: "/" },
];

const fits = [
  { name: "You teach an exam", detail: "SAT, NCLEX, MCAT, LSAT, the FE. Your followers need questions, practice tests and a plan, and today they buy those from someone else." },
  { name: "You teach a profession", detail: "Engineers, nurses or designers follow you to learn the job. Their employers would pay to train a whole team your way." },
  { name: "You have more demand than hours", detail: "You sell your time, a PDF or a course, and each student pays you once. A platform lets them pay monthly without more of your hours." },
];

const stages = [
  { file: "scotts-sat-prep", width: 1600, height: 1000, step: "Before", name: "Scott's SAT Prep", detail: "One tutor selling his time by the hour, plus a course on a platform he rented from another developer.", alt: "The Scott's SAT Prep home page with a photo of Scott and a button to book a free call" },
  { file: "blueprint-home", width: 1600, height: 1000, step: "Now", name: "1500 Blueprint", detail: "A platform he owns. Students join free, upgrade to a monthly plan, and subscribe to a name that does not depend on his.", alt: "The 1500 Blueprint home page with a free sign-up button" },
  { file: "blueprint-ladder", width: 1600, height: 1000, step: "Next", name: "PrepBlu", detail: "The same platform, being renamed so it can cover exams beyond the SAT, with a tutor marketplace already inside it.", alt: "The pricing page with Free, Core and Max plans side by side" },
];

export default function EducationPage() {
  return (
    <FrontierShell>
      <JsonLd data={graph(breadcrumbNode([{ name: "Pontian", path: "/" }, { name: "Education", path: "/education" }]))} />
      <div className={`${frontier.home} ${styles.page}`}>
        <a className={frontier.skip} href="#content">Skip to content</a>
        <FrontierHeader context="Education" home="/education" action={{ label: "Talk with us", href: "/contact" }} pages={menu} />
        <main id="content">
          <section className={`${frontier.hero} ${styles.hubHero}`} aria-labelledby="education-title">
            <div>
              <p className={styles.overline}>Pontian Education</p>
              <h1 id="education-title" className={frontier.headline}>
                <span>We build the platform</span>
                <span>behind your teaching.</span>
              </h1>
              <p className={styles.lede}>You have an audience and a way of teaching. We build and run the software that turns them into a subscription business you own, and we are paid with a minority stake.</p>
              <div className={styles.hubActions}>
                <Link href="/contact" className={styles.hubPrimary}>Talk with us <ArrowUpRight size={18} strokeWidth={1.5} aria-hidden="true" /></Link>
                <a href="#scott" className={styles.hubSecondary}>See what we built for Scott</a>
              </div>
            </div>
            <a href="#who" className={frontier.explore}>
              <ArrowDown size={22} strokeWidth={1.5} aria-hidden="true" />
              <span>Scroll to explore</span>
            </a>
          </section>

          <section id="who" className={styles.section} aria-labelledby="who-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>Who it is for</p>
                <h2 id="who-heading" className={styles.title}>Creators whose audience already wants to learn from them.</h2>
              </div>
              <p>If one of these describes you, we would like to talk.</p>
            </Reveal>
            <ol className={styles.terms}>
              {fits.map((fit, index) => (
                <li key={fit.name}>
                  <span>0{index + 1}</span>
                  <h3>{fit.name}</h3>
                  <p>{fit.detail}</p>
                </li>
              ))}
            </ol>
          </section>

          <section id="stages" className={styles.section} aria-labelledby="stages-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>What we did for Scott</p>
                <h2 id="stages-heading" className={styles.title}>A tutor&apos;s personal brand became a business with monthly revenue.</h2>
              </div>
              <p>Scott Robinson is an SAT tutor with a following of his own. We started with a set of drills in June 2026 and have kept building since.</p>
            </Reveal>
            <ol className={styles.stages}>
              {stages.map((stage) => (
                <li key={stage.name}>
                  <div className={styles.stageImage}><Image src={`/education/scott/${stage.file}.jpg`} alt={stage.alt} width={stage.width} height={stage.height} sizes="(max-width: 900px) 100vw, 30vw" /></div>
                  <span>{stage.step}</span>
                  <h3>{stage.name}</h3>
                  <p>{stage.detail}</p>
                </li>
              ))}
            </ol>
          </section>

          <ScottShowcase
            overline="Scott's platform today"
            heading="Fifteen areas, built in six months."
            lead="Every screen here was built for Scott since June 2026, and he owns all of it. Pick a screen to look at it."
          />

          <section id="offer" className={styles.section} aria-labelledby="offer-heading">
            <Reveal className={styles.sectionHeading}>
              <div>
                <p className={styles.overline}>The offer</p>
                <h2 id="offer-heading" className={styles.title}>What each of us does.</h2>
              </div>
              <p>Pontian is a small software team. We build for one business at a time and keep working on it after launch.</p>
            </Reveal>
            <ol className={styles.terms}>
              <li>
                <span>01</span>
                <h3>You teach</h3>
                <p>You make the lessons and the questions and stay the person your audience knows. The brand and the audience stay yours.</p>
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
            <h2 id="next-heading" className={frontier.statementText}>Tell us what you teach and who follows you.</h2>
            <div className={styles.closeBody}>
              <p>We will walk you through what we built for Scott and sketch what yours could look like.</p>
              <Link href="/contact" className={styles.contact}>Talk with Pontian <ArrowUpRight size={18} strokeWidth={1.5} aria-hidden="true" /></Link>
            </div>
            <footer className={styles.footer}>
              <Link href="/">Pontian <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" /></Link>
              <Link href="/case-studies/1500-blueprint">The 1500 Blueprint case study <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" /></Link>
              <LegalLinks />
            </footer>
          </section>
        </main>
      </div>
    </FrontierShell>
  );
}
