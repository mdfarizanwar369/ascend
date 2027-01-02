# How Ascend estimates muscle use in Your Week in 3D

## What a 10-lap swim tells us

“I went swimming using breast stroke for 10 laps” gives Ascend the stroke and lap count. The saved session shows **Swimming · Breaststroke · 10 laps**. The athlete can review the entry and add minutes if known. No pool length, pace or lap convention is assumed. An untimed swim contributes one activity and no strength sets. It carries no calorie estimate.

The quads help drive the kick. The inner thighs (adductors) pull the legs together. The hamstrings help reset the legs. The chest and back power the pull, the biceps bend the elbows, the shoulders stabilize the arms, and the trunk helps hold body position. See [U.S. Masters Swimming’s breaststroke guide](https://www.usms.org/fitness-and-training/guides/breaststroke), [kick mechanics](https://lanemate.usms.org/fitness-and-training/guides/breaststroke/kick) and [pull mechanics](https://www.usms.org/fitness-and-training/guides/breaststroke/pull).

## How to read the blue regions

Blue shows representative muscle groups for a typical full movement. Each recorded activity contributes once per highlighted region. It takes no position on which side worked harder, how much a muscle contracted, soreness or readiness to train. Even competitive breaststrokers can use [different recruitment patterns](https://pubmed.ncbi.nlm.nih.gov/25802983/). The [front crawl research review](https://pmc.ncbi.nlm.nih.gov/articles/PMC9982531/) also found uneven coverage of muscles across studies.

The body groups individual muscles into broad regions. For example, back includes the lats. The model does not separate hip flexors or forearms. An unlit region can still be involved. Mint shows recorded strength sets. When both apply, the combined view keeps the mint highlight and the breakdown shows both counts.

## Swimming

| Entry | Body regions highlighted | Basis and limits |
| --- | --- | --- |
| Swimming, stroke unspecified | Shoulders, back, chest, core, quads, hamstrings | A conservative selection shared by the four full strokes below. The athlete can choose a stroke for more detail. |
| Breaststroke | Shoulders, back, chest, core, quads, hamstrings, inner thighs, biceps | The [kick and recovery](https://www.usms.org/fitness-and-training/guides/breaststroke) are distinctive. The inner thighs get a separate selection on the model. |
| Freestyle | Shoulders, back, chest, core, quads, hamstrings, triceps, glutes | Ascend interprets freestyle as [front crawl](https://www.usms.org/fitness-and-training/guides/freestyle), with an alternating pull, body rotation and flutter kick. |
| Backstroke | Shoulders, back, chest, core, quads, hamstrings, glutes, biceps, triceps | The [backstroke guide](https://www.usms.org/fitness-and-training/guides/backstroke) describes a pull with both elbow flexion and extension, arm recovery, spinal stability and a flutter kick. |
| Butterfly | Shoulders, back, chest, core, quads, hamstrings, glutes, triceps | The [synchronized pull and dolphin kick](https://www.usms.org/fitness-and-training/guides/butterfly) use many of the same regions as freestyle. The explanation describes how the movement differs. |

## Other supported activities

| Activity | Body regions highlighted | Evidence and limits |
| --- | --- | --- |
| Walking | Quads, glutes, hamstrings, calves | [Walking simulations](https://pubmed.ncbi.nlm.nih.gov/18822415/) link these groups to support and forward movement. Speed affects their contributions. |
| Running | Quads, glutes, hamstrings, calves | [Running gait analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC2973845/) and [speed comparisons](https://med.stanford.edu/content/dam/sm/ortho/documents/humanperformance/publications/Hamner2013.pdf) distinguish braking, support and propulsion. |
| Hiking | Quads, glutes, hamstrings, calves | [Slope and speed research](https://pmc.ncbi.nlm.nih.gov/articles/PMC3262943/) supports a different emphasis for climbs and descents. The app does not infer the actual route. |
| Cycling | Quads, glutes, hamstrings, calves | [Cycling review](https://www.sciencedirect.com/science/article/pii/S1466853X05000362) and [pedaling measurements](https://pubmed.ncbi.nlm.nih.gov/20719600/). Cadence, resistance and technique matter. |
| Rowing | Quads, glutes, hamstrings, calves, back, shoulders, biceps, triceps, core | [Concept2’s stroke phases](https://www.concept2.com/training/articles/rowing-muscles-used) describe the drive and recovery on a sliding seat. Fixed-seat rowing may differ. |
| Football and futsal | Quads, glutes, hamstrings, calves, inner thighs, core | Assumes outfield soccer. Evidence covers [leg activation](https://pubmed.ncbi.nlm.nih.gov/17549955/), [adductors](https://pubmed.ncbi.nlm.nih.gov/30102108/) and [trunk mechanics](https://pubmed.ncbi.nlm.nih.gov/39462302/). Applying this to futsal is an approximation. |
| Badminton | Quads, glutes, hamstrings, calves, shoulders, core, back, chest, triceps | Combines [forward lunges](https://pmc.ncbi.nlm.nih.gov/articles/PMC11944875/) and the [overhead smash](https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2025.1596670/full). The athlete’s actual shots and racket side are unknown. |
| Tennis | Quads, glutes, hamstrings, calves, shoulders, core, chest, triceps | Based on the [serve sequence](https://pmc.ncbi.nlm.nih.gov/articles/PMC3445225/), [leg measurements](https://pubmed.ncbi.nlm.nih.gov/27733665/) and [shoulder measurements](https://journals.sagepub.com/doi/10.1177/036354658801600509). A session of groundstrokes alone can differ. |

## Boundaries

- This version reads personal Quick Activity logs. The coach wall and imported watch sessions are outside this change.
- The text helper recognizes common phrases. Mixed strokes and sports should be logged separately. Use Other activity for unsupported movements or drills. Unknown entries can be saved with a duration and remain unhighlighted.
- One entry stores one volume unit, such as laps, lengths or metres. When both laps and a pool size appear, the lap count takes precedence.
- The model estimates participation only. The existing timed calorie estimates remain rough. [The Adult Compendium](https://pacompendium.com/water-activities/) distinguishes recreational and competitive efforts even for the same stroke.
