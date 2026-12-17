"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Camera, Dumbbell, Menu, Minus, Plus, Sparkles, X } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AppScreen, ExpandScreen } from "./AppScreen";
import s from "./landing.module.css";

const sections = [
  { href: "#top", title: "Overview" },
  { href: "#for-members", title: "For members" },
  { href: "#for-gyms", title: "For gyms" }
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState("#top");
  const header = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const anchors = sections.map(({ href }) => document.querySelector(href));
    function update() {
      const current = anchors.filter(element => element && element.getBoundingClientRect().top < window.innerHeight * .36);
      setSection(sections[Math.max(0, current.length - 1)].href);
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        menu.current?.focus();
      }
    }
    function onOutside(event: Event) {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  }, [open]);

  return (
    <header className={s.header} ref={header}>
      <div className={s.wrap}>
        <a href="#top" className={s.wordmark} onClick={() => setOpen(false)} aria-label="Ascend homepage">
          <Image priority src="/brand/ascend-mark-exact.png" alt="" width={46} height={37} />Ascend
        </a>
        <div className={s.headerButtons}>
          <ThemeToggle className={s.theme} />
          <Link href="/login" className={s.open}>Open Ascend <ArrowUpRight size={17} /></Link>
          <button ref={menu} type="button" className={s.menu} aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open} aria-controls="landing-nav" onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
        <nav id="landing-nav" aria-label="Website navigation" className={s.links} data-open={open}>
          {sections.map(({ href, title }) => (
            <a href={href} key={href} aria-current={section === href ? "location" : undefined} onClick={() => setOpen(false)}>{title}</a>
          ))}
          <Link href="/demo">Product tour <ArrowUpRight size={14} /></Link>
        </nav>
      </div>
    </header>
  );
}

const moments = [
  {
    icon: Camera, title: "Log lunch with a photo", screen: "meal", image: "lunch",
    description: "Snap a photo or type what you ate. Check Ascend’s estimate, adjust the portions and save your meal."
  },
  {
    icon: Dumbbell, title: "Fit in a workout", screen: "workout", image: "goal-strength",
    description: "Only have 20 minutes? Tell Zoe where you are and what equipment you have. She’ll build a workout you can do there."
  },
  {
    icon: Sparkles, title: "Check in with Zoe", screen: "coach", image: "goal-recovery",
    description: "Ask how your week is going. Zoe uses your recent check-ins, workouts and recovery to suggest what to focus on tomorrow."
  }
] as const;

export function MemberGuide() {
  const [active, setActive] = useState(0);
  const item = moments[active];
  return (
    <div className={s.guide}>
      <div className={s.momentVisual}>
        <Image key={item.image} src={item.image === "lunch" ? "/landing/lunch.webp" : `/workouts/${item.image}.jpg`} fill sizes="(max-width: 760px) 100vw, 600px" alt="" />
        <div className={s.screenshot} key={item.screen}>
          <AppScreen name={item.screen} />
        </div>
        <ExpandScreen name={item.screen} compact />
      </div>
      <div className={s.accordion}>
        {moments.map(({ icon: Icon, title, description }, i) => (
          <div key={title} className={s.moment}>
            <h3>
              <button type="button" aria-expanded={active === i} aria-controls={`moment-${i}`}
                aria-disabled={active === i} onClick={() => setActive(i)}>
                <Icon /><span>{title}</span>{i === active ? <Minus /> : <Plus />}
              </button>
            </h3>
            <p id={`moment-${i}`} hidden={active !== i}>{description}</p>
          </div>
        ))}
        <Link href="/demo" className={s.textLink}>Take the full product tour <ArrowRight size={19} /></Link>
      </div>
    </div>
  );
}

const roles = [
  {
    name: "Trainers", screen: "trainer", heading: "Pick up where your client left off.",
    detail: "See what your client logged between sessions. Review their workouts and meals, then decide together what to change next."
  },
  {
    name: "Gym owners", screen: "owner", heading: "See who needs a check-in.",
    detail: "Review trainer rosters and find members without a coach. Spot clients nearing the end of a package who haven’t booked their next session."
  }
] as const;

export function TeamGuide() {
  const [role, setRole] = useState(0);
  const { screen, heading, detail } = roles[role];
  return (
    <div className={s.teamGrid}>
      <div>
        <p className={s.eyebrow}>For gyms</p>
        <div className={s.switcher} role="group" aria-label="View Ascend by role">
          {roles.map((r, i) => (
            <button key={r.name} type="button" onClick={() => setRole(i)} aria-pressed={i === role}>{r.name}</button>
          ))}
        </div>
        <div aria-live="polite">
          <h2 id="teams-title">{heading}</h2>
          <p>{detail}</p>
        </div>
        <a href="#contact" className={s.secondary}>Request a walkthrough <ArrowDownRight /></a>
      </div>
      <div className={s.teamVisual}>
        <Image src="/workouts/location-gym.jpg" fill sizes="(max-width: 760px) 100vw, 600px" alt="" />
        <div className={s.screenshot} key={screen}>
          <AppScreen name={screen} />
        </div>
        <ExpandScreen name={screen} compact />
      </div>
    </div>
  );
}
