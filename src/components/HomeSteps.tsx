import { useId } from 'react';

import styles from './HomeSteps.module.css';

export type HomeStep = { title: string; body: string };

export type HomeStepsProps = {
  /** Home.stepsHeading: the section's h2. */
  heading: string;
  /** The three steps, in order; the number shown is the position, as real text. */
  steps: HomeStep[];
  /** The financing page link, finished: the car is already in `href` when one is selected. */
  link: { href: string; label: string };
};

/**
 * "Cómo funciona" on the home (S17.4): an ordered list of steps in one hairline container,
 * then the link to the financing page. Static: it reads no data, stores nothing and needs
 * no script. The titles are text, not headings: the h2 is the section's only heading.
 */
export function HomeSteps({ heading, steps, link }: HomeStepsProps) {
  const headingId = useId();
  return (
    <section className={styles.section} aria-labelledby={headingId} data-testid="home-steps">
      <h2 id={headingId} className={styles.heading}>
        {heading}
      </h2>
      <ol className={styles.list}>
        {steps.map((step, index) => (
          <li key={step.title} className={styles.step}>
            <span className={styles.badge}>{index + 1}</span>
            <span className={styles.title}>{step.title}</span>
            <p className={styles.body}>{step.body}</p>
          </li>
        ))}
      </ol>
      <a href={link.href} className={styles.link} data-testid="home-funding-link">
        {link.label}
      </a>
    </section>
  );
}
