
## The 2026-10-07 pass: all 266 images labelled

Before this pass, 41 images carried 43 boxes. Now all 266 carry **1611**, and the
distribution is the point as much as the count:

| class | was | now |
|---|---|---|
| plate | 12 | 465 |
| dumbbell | 1 | 430 |
| med_ball | 10 | 201 |
| kettlebell | 12 | 150 |
| **barbell** | **3** | **146** |
| baseball | 2 | 108 |
| golf_ball | 2 | 72 |
| tennis_ball | 1 | 39 |

**The 225 frames were the valuable half and were the unlabelled half.** They are
1440x1920 portrait -- the geometry a phone actually hands the detector -- with
objects at 2-15% of the frame. The 41 images labelled before are close-ups at
26-56%. A detector trained only on close-ups predicts boxes too large, which a
scale pipeline reads as a scale too small: exactly what `plateScaleIfAdmitted`
measured on 2026-10-07 (bench 3.9x, row 4.7x, press 1.9x too small against the
scale each take needed). That is the symptom this pass exists to remove.

**How a box was placed.** By eye, on one frame of a clip, rendered at 950px with a
20-cell grid; carried onto that clip's siblings by the frames' own ORB homography;
then looked at again on a contact sheet. Where the carry drifted off its object it
was replaced by eye or dropped -- it is a starting point, never the label. On the
clips whose floor is featureless dark tile the homography finds nothing and every
frame was placed by eye.

**Twenty-two images are negatives** (`"boxes": []`): plyo boxes, mats, a tape
measure on the floor. None of the eight classes is in them. They stay in the set
because a detector that has never seen a gym with nothing in it reports a plate in
every one.

**Known coarseness, stated rather than hidden:** the dense dumbbell racks
(IMG_0017-0023, IMG_0036-0038) are labelled rack-wide and some boxes span two
dumbbells. `dumbbell` is not an implement any capture mode tracks -- plate,
barbell, med_ball and kettlebell are the ones the scale pipeline reads -- so the
care went there. Re-tightening the dumbbell racks is open work.

**Corrected 2026-11-23:** the two yellow objects tucked behind the plates in
IMG_0043 and IMG_0044 are the tops of standing cones, not med balls. They were
labelled `med_ball` here (two boxes in each file) and the shipped detector was
trained with them; those four boxes are removed. A cone is none of the eight
classes, so it is left unlabelled. The next retrain is the first without them.

**Relabelled 2026-11-23 from outlines.** Every `labels/*.json` is now the tight
box around an object's outline, generated from `outlines.coco.json` (the
cleaned Roboflow instance-segmentation export, project "Forge Equipment
Outlines"). The hand boxes above are in git history. What changed besides the
fit: the plate tree's pole is no longer a `barbell`, the coloured balls in the
ball-row photos are weighted baseballs and labelled `baseball`, objects the
hand boxes missed (balls in the blurry rows, the IMG_0005 plate cut by the tape
measure, 14 photos the hand labels left empty) are labelled, and 8 photos stay
true negatives. Objects cut off at the photo's edge are deliberately left out.

**Cleaned 2026-12-16: 249 outlines removed, 3,673 -> 3,424.** A check of every
outline smaller than a quarter of the largest of its class in the same photo
(352 of them, each viewed in context on a contact sheet) found most were not
objects: 126 scraps lying inside a bigger outline (lettering, shadow, a plate's
own face), 44 rack J-hooks and bar fragments labelled `barbell`, 12 gaps between
med balls, 57 other `plate` scraps (bar-sleeve tops, tape-measure patches, the
plate tree's arms, blur on a dark floor), the plate tree's own frame labelled
`barbell` in the IMG_0007 and IMG_0008 clips (8 outlines), and two objects cut
off at the photo edge in IMG_0062_frame1. Every scrap became its own box in
training, teaching the detector that a patch of lettering is a whole plate.
Real plates partly hidden behind a rack upright or a bar were kept. The
Roboflow project "Forge Equipment Outlines" still holds the old outlines; this
file is the training source, so a fresh Roboflow export must not be copied over
it without removing the same scraps first.
