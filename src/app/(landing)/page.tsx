import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import { FrontierHeader } from "@/components/landing/frontier-header";
import { Industries } from "@/components/landing/industries";
import { LegalLinks } from "@/components/legal/legal-links";
import { pageMetadata } from "@/lib/seo";
import styles from "./frontier.module.css";

export const metadata = pageMetadata({
  title: "Pontian Technologies | Frontier Technology Partner for Intelligence Operations",
  absoluteTitle: true,
  description: "Pontian Technologies builds custom software, data systems and AI tools around how your operation actually works, connects the records it already has, and keeps them running.",
  path: "/",
  socialTitle: "Pontian Technologies",
});

export default function PontianPage() {
  return (
    <div className={styles.home}>
      <a className={styles.skip} href="#content">Skip to content</a>
      <FrontierHeader />
      <main id="content">
        <section className={styles.hero} aria-label="Introduction">
        <h1 className={styles.headline}>
          <span>Frontier Technology Partner</span>
          <span>For Intelligence Operations</span>
        </h1>
        <a href="#industries" className={styles.explore}>
          <ArrowDown aria-hidden="true" size={22} strokeWidth={1.5} />
          <span>Scroll to Explore</span>
        </a>
        </section>
        <Industries />
        <section className={styles.statement} aria-labelledby="pontian-approach">
          <div className={styles.statementAccent} aria-hidden="true"><span /><span /><span /></div>
          <h2 id="pontian-approach" className={styles.statementText}>
            We build custom software, integrate AI and business systems, and keep them running, with a clear vision for what comes next.
          </h2>
        </section>
        <section className={styles.education} aria-labelledby="pontian-education">
          <div className={styles.educationCopy}>
            <p className={styles.educationLabel}>Pontian Education</p>
            <h2 id="pontian-education" className={styles.educationTitle}>We also build learning platforms for creators who teach.</h2>
            <p>Scott Robinson&apos;s SAT business began as one tutor and a rented course. We built him a platform with 15 areas that students now pay for monthly.</p>
            <Link href="/education" className={styles.educationLink}>See Pontian Education <ArrowUpRight size={18} strokeWidth={1.5} aria-hidden="true" /></Link>
          </div>
          <Link href="/education" className={styles.educationShot} aria-label="See Pontian Education" tabIndex={-1}>
            <Image src="/education/scott/app-home.jpg" alt="The home screen of the SAT platform Pontian built for Scott Robinson" width={2000} height={1197} sizes="(max-width: 900px) 100vw, 46vw" />
          </Link>
        </section>
      </main>
      <footer className="border-t border-white/10 bg-[#080808] px-6 py-6 text-[#bdbdbd]">
        <LegalLinks />
      </footer>
    </div>
  );
}
