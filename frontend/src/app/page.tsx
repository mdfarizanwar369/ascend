import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Play } from "lucide-react";
import { PublicFooter } from "@/components/legal/PublicFooter";
import { WaitlistForm } from "@/components/waitlist/WaitlistForm";
import { SiteHeader, MemberGuide, TeamGuide } from "@/components/landing/Guides";
import { PhoneScene } from "@/components/landing/PhoneScene";
import s from "@/components/landing/landing.module.css";

export const metadata: Metadata = {
  title: "Ascend | Fitness accountability between sessions",
  description:
    "Ascend turns meals, movement, recovery, and progress into one clear next action, with Coach Zoe and optional trainer support.",
  alternates: { canonical: "/" }
};

function StoreLink() {
  return (
    <a className={s.store} href="https://apps.apple.com/my/app/ascend-fitness-nutrition/id6810864942">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
        <path d="M16.9 1c.1 1.4-.5 2.8-1.4 3.8-.9 1-2.2 1.7-3.5 1.6-.2-1.3.5-2.8 1.3-3.7.9-1 2.4-1.7 3.6-1.7ZM20.7 8.1a5.1 5.1 0 0 0-2.6 4.4 5 5 0 0 0 3.2 4.6c0 .2-.5 1.8-1.6 3.4-1 1.5-2.1 3-3.8 3-1.6 0-2.1-1-4-1s-2.5 1-4 1c-1.6 0-2.9-1.6-3.9-3.1C1.8 17.2.1 11.5 2.5 8.2a5.9 5.9 0 0 1 4.9-2.6c1.6 0 3.1 1.1 4 1.1.9 0 2.9-1.4 4.9-1.2 1 .1 3 .4 4.4 2.6Z"/>
      </svg>
      Download on the App Store <ArrowUpRight size={15} />
    </a>
  );
}

export default function HomePage() {
  return (
    <main id="top" className={s.page}>
      <SiteHeader />
      <section className={s.hero} aria-labelledby="pitch">
        <div className={s.heroGrid}>
          <div className={s.intro}>
            <p className={s.eyebrow}><span className={s.light} />AI fitness coaching</p>
            <h1 id="pitch">Coaching that<br /><span>moves with you.</span></h1>
            <p className={s.summary}>
              Track meals, workouts and recovery in one place. Ascend’s AI coach, Zoe, turns your daily activity into one clear next step.
            </p>
            <div className={s.actions}>
              <Link href="/login" className={s.primary}>Start free <ArrowRight size={20} /></Link>
              <Link href="/demo" className={s.secondary}><Play size={16} fill="currentColor" /> See how it works</Link>
            </div>
            <div className={s.availability}><StoreLink /><span>No credit card required</span></div>
          </div>
          <PhoneScene />
          <a href="#how-it-works" className={s.scroll}><ArrowDown size={16} />Scroll to explore</a>
        </div>
      </section>

      <section className={s.members} id="how-it-works" aria-labelledby="member-title">
        <div className={s.wrap} id="for-members">
          <div className={s.featureHeading}>
            <div>
              <p className={s.eyebrow}>For members</p>
              <h2 id="member-title">Between sessions,<br />what comes next?</h2>
            </div>
            <p>Lunch out. A short break to train. A late night. See how Coach Zoe works with the time and energy you have today.</p>
          </div>
          <MemberGuide />
        </div>
      </section>

      <section id="for-gyms" className={s.teams} aria-labelledby="teams-title">
        <div className={s.wrap}>
          <TeamGuide />
        </div>
      </section>

      <section id="contact" className={s.contact} aria-label="Get started">
        <div className={s.wrap}>
          <div className={s.closing}>
            <Image src="/brand/ascend-mark-exact.png" alt="" width={68} height={55} />
            <h2>Start with today.</h2>
            <p>Log your first meal or plan your next workout with Zoe. Start free on iOS, Android or the web.</p>
            <Link href="/login" className={s.primary}>Start free <ArrowRight size={20} /></Link>
            <StoreLink />
          </div>
          <WaitlistForm />
        </div>
      </section>
      <div className={s.footer}><PublicFooter /></div>
    </main>
  );
}
