import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { getTranslations } from "next-intl/server";
import { svg } from "@/components/icons";
import { HeroFrame } from "./HeroFrame";
import { HeroParallax } from "./HeroParallax";
import "./vw-hero.css";

/** Splits a title at the word boundary that makes the two lines closest in length. */
function splitTitle(title: string): [string, string] {
  const words = title.trim().split(/\s+/);
  if (words.length < 2) return [title, ""];
  let best = 1;
  let bestGap = Infinity;
  for (let i = 1; i < words.length; i++) {
    const gap = Math.abs(
      words.slice(0, i).join(" ").length - words.slice(i).join(" ").length,
    );
    if (gap < bestGap) {
      bestGap = gap;
      best = i;
    }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/**
 * Layer order (back to front):
 *   sky art  ->  text  ->  foreground art (buildings + people)
 * The text slides down on scroll and disappears behind the foreground.
 */
export async function Hero({
  enter,
}: {
  enter: { href: string; text: string };
}) {
  const t = await getTranslations("marketing");
  const [line1, line2] = splitTitle(t("hero.title"));

  return (
    <HeroFrame>
      <img
        className="vw-hero-art vw-hero-sky"
        src="/hero/sanchalix-hero-sky.svg"
        alt=""
        aria-hidden="true"
      />

      <HeroParallax className="vw-hero-copy">
        <div className="vw-hero-box">
          <SpaceBetween size="l" alignItems="center">
            <SpaceBetween size="xs" alignItems="center">
              <div className="vw-hero-layer vw-hero-layer-1">
                <Box variant="awsui-key-label" color="text-status-warning">
                  {t("tagline")}
                </Box>
              </div>
              <div className="vw-hero-layer vw-hero-layer-2">
                <Box variant="h1" className="vw-hero-title">
                  <span className="vw-hero-line">{line1}</span>
                  {line2 && <span className="vw-hero-line">{line2}</span>}
                </Box>
              </div>
            </SpaceBetween>

            <div className="vw-hero-layer vw-hero-layer-3 vw-hero-lede">
              <Box
                variant="p"
                fontSize="heading-s"
                fontWeight="normal"
                color="text-body-secondary"
              >
                {t("hero.body")}
              </Box>
            </div>

            <div className="vw-hero-layer vw-hero-layer-4">
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  variant="primary"
                  href={enter.href}
                  iconSvg={svg("signIn")}
                >
                  {enter.text}
                </Button>
                <Button href="#features">{t("hero.seeFeatures")}</Button>
              </SpaceBetween>
            </div>
          </SpaceBetween>
        </div>
      </HeroParallax>

      <img
        className="vw-hero-art vw-hero-front"
        src="/hero/sanchalix-hero-foreground.svg"
        alt=""
      />
    </HeroFrame>
  );
}
