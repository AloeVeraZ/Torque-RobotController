# Calibrate: what a person does by hand

This lists every step in Calibrate → Electronics and Calibrate → Mechanisms that needs a person, for every kind of device and mechanism Torque supports. It was read from the code at commit `05b84f5` on `testing`. Line numbers point at that commit, so they drift as the files change. `ui/simulation.js` was being edited by another agent at the time, so its line numbers are from the committed copy (`git show 05b84f5:ui/simulation.js`), not the working tree.

The IMU is being changed while this was written. Its two steps are described the way they will work, and are marked **(changing now)**. Everything else is described as the code is at `05b84f5`.

How to read it:

- **Where** is the place on screen, named as it is shown.
- **By hand** is what the person does.
- **Robot moves itself** says whether Torque drives a motor or servo during the step. "No" means only the person moves anything.

## Summary

### Calibrate → Electronics

| # | Where | By hand | Robot moves itself |
|---|---|---|---|
| E1 | Electronics → Before you start | Put the robot on a stand with its wheels off the ground, move every arm, lift and slide back to where it starts, then press Zero the encoders. | No |
| E2 | Electronics → Setup (chassis) | Pick the drivetrain and the drive motor on each wheel. On a swerve, also pick each steering servo and steering encoder. Press Use these. | No |
| E3 | Electronics → Setup → the board | Tap a motor or servo, then tap the reading it moves, to draw each link Torque could not guess. | No |
| E4 | Electronics → a motor | Pick Direction, Speed and Burst, press Move it, and watch what moved. | Yes, one motor for the burst |
| E5 | Electronics → a motor → Which way it turns | Say Yes, forward or No, backwards. On a steered wheel, point the wheel straight ahead by hand first. | Yes (the move in E4) |
| E6 | Electronics → a motor or servo → what changed | Press Link it on each reading that really belongs to it, or It has no sensor. | No |
| E7 | Electronics → a motor with no encoder cable | Watch it turn, then press It turned. | Yes |
| E8 | Electronics → a continuous servo | Pick Direction, Speed and Burst, press Move it, then link what changed. | Yes, a wake-up pulse and a burst |
| E9 | Electronics → a servo | Tick Enabled, pick From, To and Hold, press Move it, then link what changed. | Yes, From to To and back |
| E10 | Electronics → a sensor nothing turns | Press Watch for a game piece, then put a game piece in front of the sensor (or press the switch) within 30 s. | No |
| E11 | Electronics → a planned link → Check | Press Check, or Check with a game piece and put one in. If it came out backwards, decide whether to press Match the robot. | Yes, unless it is a game-piece link |
| E12 | Electronics → IMU **(changing now)** | In the pop-up, stand behind the robot, turn it a quarter turn to your left, and press Done. | No |
| E13 | Electronics → Pinpoint (with pods) | Press Watch while I move it, keep the robot still a moment, then roll the X pod and the Y pod by hand, or push the robot forward and then sideways. | No |
| E14 | Electronics → Pinpoint (alone, no pods) | Press Watch while I move it, keep it still a moment, then turn the robot on the floor. | No |
| E15 | Electronics → OTOS | Press Watch while I move it, keep it still a moment, then slide the robot a little forward and then sideways. | No |
| E16 | Electronics → any device → Skip this check | Decide to leave a device unchecked. | No |

### Calibrate → Mechanisms

| # | Where | By hand | Robot moves itself |
|---|---|---|---|
| M1 | Mechanisms → Control Hub | Plug the Control Hub in by USB-C or join its Wi-Fi, then press Set up from the Control Hub. | No |
| M2 | Mechanisms → Chassis → A name in Setup is not on the Control Hub | Match each missing name in Electronics, or change Setup. | No |
| M3 | Mechanisms → Chassis → Point the wheels straight (swerve) | Turn each pod by hand until its wheel points straight ahead, all the same way round, then press They all point straight. | No |
| M4 | Mechanisms → Chassis → a pod → Tune the steering (swerve) | Pick Allowed past the target and Allowed short of it, press Tune it · 2 min, and keep clear. | Yes, about two minutes |
| M5 | Mechanisms → Chassis → a pod → Turn left, Turn right (swerve) | Watch the wheel and say Yes or No, it went the other way. | Yes |
| M6 | Mechanisms → Chassis → All wheels together | For each of the four moves, watch every wheel and answer Yes, all of them or No, one did not. | Yes, every drive motor for about a second |
| M7 | Mechanisms → Chassis → IMU tuning **(changing now)** | Pick A turn has to end within, put the robot on the floor with room to spin, and press Run test. Nothing else by hand. | Yes, turns on the spot |
| M8 | Mechanisms → Chassis → IMU tuning → Check it | Watch four quarter turns, then answer Yes, left first, and it stops on target, It turned right first, or It misses or wobbles. | Yes |
| M9 | Mechanisms → Position → Push it forward | Line the back of the robot up with a tile seam, press Start, push it straight forward 48 in, and press Done. | No |
| M10 | Mechanisms → Position → Push it left | Line one side up with a seam, press Start, push it straight left 48 in without turning, and press Done. | No |
| M11 | Mechanisms → Position → Spin it in place (not OTOS) | Press Start, turn the robot on the spot counterclockwise a few whole turns, keeping its centre still, and press Done. | No |
| M12 | Mechanisms → Position → Use | Read each result and press Use to keep the correction. | No |
| M13 | Mechanisms → a mechanism → Link | Pick which device in the configuration each part is, then press These are its ports. | No |
| M14 | Mechanisms → a mechanism → Direction | Press Run it briefly and watch, then say whether that was its positive way or backwards. | Yes, a short pulse |
| M15 | Mechanisms → a mechanism → Units | Type counts a turn, ratio, units, spool size and stages. Then press Mark here, move it a distance you can measure, type how far it went, and press Check. A part with an analog sensor instead needs two known angles, typed and captured. | No |
| M16 | Mechanisms → a mechanism → Zero | Put it where zero is (on its switch, against its stop, or at its start), press Set zero here, do that three times, and press Zero is good. | No |
| M17 | Mechanisms → a mechanism → Range | Move it slowly to each end, set the low and high limits a little inside the hard stops, and press Range is right. | No (or yes, if you drive it with its slider in Debug) |
| M18 | Mechanisms → a mechanism → Feedforward | Press Run the ramp, keep clear, and press Use these. | Yes, a slow ramp both ways |
| M19 | Mechanisms → a mechanism → Feedback | Suggest or type the gains, press Run the step on the robot, read the plot, and press It settles: use these. A servo with feedback has Check arrival and It arrives instead. | Yes |
| M20 | Mechanisms → a mechanism → Thresholds | Pick the reading, press Capture without with no piece (or released), then Capture with while holding a piece there (or pressing it), and press Use this threshold. | No |
| M21 | Mechanisms → a mechanism → Save | Press Save as calibrated. | No |
| M22 | Mechanisms → Settings the simulation runs on | Type the shooter's numbers, the hood angle for each flywheel speed, the turret's limits, the transfer and feeder times, each intake's times and servo positions, and each moving part's stops and positions. | No |

That is 16 manual steps in Electronics and 22 in Mechanisms, 38 in all. The Camera tab has 3 more (listed near the end), which are outside Electronics and Mechanisms.

## Which flow each kind of device gets

Electronics lists the motors, servos and continuous servos in the active configuration, plus every device Torque Debug gets a reading from (`devices`, `ui/sim-links.js:33`; `rows`, `ui/sim-links.js:237`). It sorts each one into a flow by its kind.

| Device | Electronics | Mechanisms |
|---|---|---|
| DC motor on a drive wheel | Motor flow (E4, E5, E6). Its answer goes to Setup and to Mechanisms. | All wheels together (M6), IMU tuning (M7, M8) |
| DC motor on a mechanism (lift, arm, flywheel, roller…) | Motor flow (E4, E5, E6). Here forward means up for a lift, out for a slide, in for an intake. | Its mechanism's steps (M13 to M21) |
| DC motor with no encoder cable (Configure says so) | E7, It turned | Usually the blind template (see Mechanisms) |
| Positional servo (goBILDA, Axon MAX or MINI positional, Actuonix linear servo) | Servo flow (E9) | The servo-with-feedback template if it has a feedback wire, otherwise the blind template |
| Continuous servo (including Axon CR and swerve steering) | Continuous servo flow (E8) | A swerve's steering servo: M3, M4, M5. Otherwise its mechanism's steps. |
| External encoder on a motor port (REV Through Bore, quadrature) | Linked when the motor that turns it moves (E6). Torque warns when it counts on another motor's port. | Units (M15) |
| Analog absolute encoder, Axon feedback wire, REV Potentiometer | An analog reading, linked when its servo or motor moves (E6) | Units with two captured angles (M15) |
| Odometry pod on a motor port | Shown as a motor. Nothing in Electronics rolls it (see Gaps). | Position: M9, M10, M11 |
| Touch sensor, magnetic limit switch, limit switch, digital sensor | Linked when a motor moves the mechanism onto it, or with a game-piece watch (E10) | Zero on its switch (M16), Thresholds pressed and released (M20) |
| Colour sensor, distance sensor | A game-piece watch (E10) | Thresholds with and without a piece (M20) |
| Control Hub or Expansion Hub IMU | E12 **(changing now)** | How the hub is mounted is read from gravity with no step. Then IMU tuning (M7, M8). |
| goBILDA Pinpoint | E13, or E14 with no pods | Position (M9, M10, M11); IMU tuning when it gives the heading |
| SparkFun OTOS | E15 | Position (M9, M10 only) |
| Webcam, Limelight | Not in Electronics | Not in Mechanisms; see the Camera tab |
| OctoQuad, navX, LEDs | See Gaps | See Gaps |

## Electronics

### E1. Before you start: zero the encoders

- **Where:** Calibrate → Electronics, the line at the top of the page (`ui/sim-links.js:341-342`; the button is handled at `ui/sim-links.js:431`).
- **By hand:** Put the robot on a stand so its wheels are off the ground. Move every arm, lift and slide back to where it starts. Press Start live readings if they are not running, then press Zero the encoders.
- **Torque does:** It resets every motor's encoder (the `R` command in `src/onbot/TorqueDebug.java:354`). Every motor and servo check after this stays locked until it is done (`lockText`, `ui/sim-links.js:263`).
- **Robot moves itself:** No. The stand matters for every step that follows.
- **Why by hand:** Torque cannot know where each mechanism's "start" is, and nothing on the robot can lift it off the floor.

### E2 and E3. The chassis and the board

- **Where:** Calibrate → Electronics → Setup, the first tile (`chassisHtml`, `ui/sim-links.js:310-320`; the board is `boardHtml`, `ui/sim-links.js:321-329`).
- **By hand:** Pick the Drivetrain (it is the same setting as Setup → Mechanisms). For each wheel, pick its drive motor. On a swerve, also pick its steering servo and steering encoder. Press Use these to put the planned links on the board. Add what Debug found (n) and Add the mechanisms' links (n) add more links when they show. On the board, tap a cause (a motor, a servo, or A game piece) and then the reading it moves to draw a link Torque could not guess.
- **Torque does:** It guesses the wheels from the motors' names (`guessChassis`, `ui/sim-links.js:132`) and plans the links: each drive motor's own encoder, and each steering servo to its encoder (`chassisLinks`, `ui/sim-links.js:146`). No planned link counts until it has been seen to work in E4 or E11.
- **Robot moves itself:** No.
- **Why by hand:** Configuration names do not always say which wheel a motor drives.

### E4 to E7. A motor

- **Where:** Calibrate → Electronics → the motor's tile (`deviceHtml`, `ui/sim-links.js:275-291`; the move is `move` and `pulse`, `ui/sim-links.js:373-385` and `395-401`).
- **By hand:**
  - E4: Pick Direction, Speed and Burst, then press Move it.
  - E5 (`dirHtml`, `ui/sim-links.js:269-273`): After it moves, answer Did the wheel roll forward? (a drive motor) or Did it go forward? (any other motor) with Yes, forward or No, backwards. For a steered wheel, point it straight ahead by hand first. For a mechanism, forward means up for a lift, out for a slide and in for an intake. The answer is kept as the motor's reversed flag and encoder sign, and goes to Setup (`ui/sim-links.js:440`).
  - E6 (`seenHtml`, `ui/sim-links.js:254-262`): Torque lists every reading that changed. Press Link it on the ones that are really on this motor. If nothing changed, press It has no sensor, or try more speed or a longer burst.
  - E7: If Configure says the encoder cable is not plugged in, watch the motor and press It turned (`ui/sim-links.js:257` and `283`).
- **Torque does:** It runs the motor at the chosen power for the chosen time, resending the power so the watchdog keeps it alive. It watches every encoder, digital, analog and I2C reading, before and during the burst. A motor's own encoder counting, or the sensor of a planned link changing, checks itself off with no tap (`ui/sim-links.js:398-399`).
- **Robot moves itself:** Yes, one motor for the burst. Above 70% speed, Torque warns you to make sure nothing can hit a hard stop (`ui/sim-links.js:283`). Torque Debug cuts a motor that stalls (`STALL_MS`, `src/onbot/TorqueDebug.java:95-97`), and stops every output if Torque goes quiet for 300 ms (`WATCHDOG_MS`, `src/onbot/TorqueDebug.java:94`).
- **Why by hand:** An encoder counts up or down, but only a person can see which way the wheel or mechanism really went.

### E8. A continuous servo

- **Where:** Calibrate → Electronics → the continuous servo's tile (`ui/sim-links.js:280-283`).
- **By hand:** Pick Direction, Speed and Burst, press Move it, and then link what changed or press It has no sensor (E6). There is no forward question for a continuous servo. Its direction is settled later in Mechanisms → Direction, or by swerve's Turn left and Turn right.
- **Torque does:** It sends a short wake-up pulse, then the burst (`ui/sim-links.js:376`).
- **Robot moves itself:** Yes.

### E9. A positional servo (Axon and linear servos too)

- **Where:** Calibrate → Electronics → the servo's tile (`ui/sim-links.js:285-286`).
- **By hand:** Tick Enabled, and the servo goes to From and holds there. Pick From, To and Hold, then press Move it. Link what changed (E6). An Axon's feedback wire is an analog reading, and you link it here.
- **Torque does:** It sends the servo from From to To and back (`ui/sim-links.js:374-382`).
- **Robot moves itself:** Yes. Ticking Enabled alone already moves the servo to From.

### E10. A sensor nothing turns

- **Where:** Calibrate → Electronics → any colour, distance, touch, digital or analog sensor that no link reaches (`ui/sim-links.js:288-289`).
- **By hand:** Press Watch for a game piece. Keep everything still while Torque takes its first reading, then put a game piece where the sensor should see it within 30 s. The words only mention a game piece, but pressing a touch or limit switch by hand during the watch works the same way. A home switch is usually linked instead by moving the motor that drives the mechanism onto it (E4).
- **Torque does:** It reads every sensor, then stops as soon as one changes, and lists what changed for you to link (E6).
- **Robot moves itself:** No.
- **Why by hand:** No motor puts a game piece in.

### E11. Checking a planned link

- **Where:** Calibrate → Electronics → Its links → Check (`linkHtml`, `ui/sim-links.js:248-251`; `check`, `ui/sim-links.js:413-419`).
- **By hand:** Press Check (or Check with a game piece and put one in). If the result is backwards, decide which is right. If the robot is right, press Match the robot. If the link is right, fix the motor's direction or its wiring.
- **Robot moves itself:** Yes, unless it is a game-piece link.

### E12. IMU **(changing now)**

- **Where:** Calibrate → Electronics → IMU. At `05b84f5` this step is a by-hand watch (`HAND_SAY.imu`, `ui/sim-links.js:296`; `BY_HAND.imu`, `ui/sim-links.js:97`). It is being replaced by the pop-up described here. The pop-up that exists now lives in Mechanisms (`handWindow` and `handDone`, `ui/sim-chassis-cal.js:676-692`), and it is the pattern being moved.
- **By hand:** A pop-up opens. Stand behind the robot, facing the way it faces, turn it a quarter turn to your left, and press Done.
- **Torque does:** It reads the turn on the IMU's axis that points up, which it takes from how Setup → Mechanisms has the hub mounted. A left turn should count up. If it counts down, Torque flips the heading. Either way it records which way is left, and so which way is right.
- **Robot moves itself:** No.
- **Why by hand:** Nothing on the robot can turn it a known way before the heading is trusted, and driving it would mix up a motor mistake with an IMU mistake.

### E13 to E15. Pinpoint and OTOS

- **Where:** Calibrate → Electronics → the Pinpoint or OTOS tile (`HAND_SAY`, `ui/sim-links.js:297-299`; `handHtml`, `ui/sim-links.js:302-305`; `handMove`, `ui/sim-links.js:405-412`; what must change, `BY_HAND`, `ui/sim-links.js:97-99`).
- **By hand:**
  - Pinpoint with pods: Press Watch while I move it and keep the robot still a moment. Then roll the X (forward) pod and the Y (sideways) pod by hand, or push the robot forward and then sideways. Both pods must count.
  - Pinpoint alone (no pods, checked as the robot's IMU): Press Watch while I move it, keep it still, then turn the robot on the floor. Only the heading must change.
  - OTOS: Press Watch while I move it, keep it still, then slide the robot a little forward and then sideways. Any of X, Y or heading changing passes.
- **Torque does:** It reads at rest, watches for up to 30 s, and stops one second after what it needs has changed. It shows each reading before and after, and turns the Pinpoint's own status into words (`PINPOINT_STATUS`, `ui/sim-links.js:111`).
- **Robot moves itself:** No.
- **Why by hand:** Nothing on the robot turns a pod or slides the OTOS over the floor while it sits on a stand.

### E16. Skip this check

- **Where:** Calibrate → Electronics → any device's header (`ui/sim-links.js:278`).
- **By hand:** Decide to leave a device unchecked. It then counts as done.

## Mechanisms: the robot and the chassis

The list on the left runs in order: Control Hub, the chassis steps, Position, each mechanism, Simulation settings, then Use it (`mechParts`, `ui/simulation.js:4661-4676`). The chassis steps unlock one at a time (`states`, `ui/sim-chassis-cal.js:372-376`).

What a chassis gets depends on its drivetrain (`DRIVE_SLOTS`, `ui/sim-hardware.js:221-224`):

- **Mecanum, X-drive, butterfly, tank (2 or 4 motors), kiwi:** All wheels together (M6), then IMU tuning (M7, M8). The drive motors' directions come from Electronics (E5). A tank turns left and right instead of sliding (`togetherMoves`, `ui/sim-chassis-cal.js:47-52`). A butterfly is checked on its mecanum wheels. Its shift to traction wheels is a mechanism of its own (a shifter or drop-down wheels, the blind template).
- **Swerve, coaxial swerve, kiwi swerve:** Point the wheels straight (M3), then each pod (M4, M5), then All wheels together (M6). These get no IMU tuning (see Gaps).
- **Differential swerve (2 or 4 modules):** No module steps (see Gaps).

### M1. Control Hub

- **Where:** Calibrate → Mechanisms → Control Hub (`ui/simulation.js:389`; the comparison table, `hubCompareHtml`, `ui/simulation.js:4499-4508`).
- **By hand:** Plug the Control Hub into the computer with a USB-C cable, or join its Wi-Fi. Press Set up from the Control Hub. If parts are missing, add them in Setup → Configure or take them out of Setup → Mechanisms.
- **Robot moves itself:** No.

### M2. A name in Setup is not on the Control Hub

- **Where:** Calibrate → Mechanisms → Chassis, shown only when names are missing (`bGone`, `ui/sim-chassis-cal.js:385`).
- **By hand:** Press Match them in Electronics and pick the real devices there, or Change it in Setup.
- **Robot moves itself:** No.

### M3. Point the wheels straight (swerve)

- **Where:** Calibrate → Mechanisms → Chassis → Point the wheels straight (`bSteer`, `ui/sim-chassis-cal.js:423-425`; it is saved at `ui/sim-chassis-cal.js:739-740`).
- **By hand:** Turn each pod by hand until its wheel points straight ahead, all the same way round (gears on the same side), then press They all point straight.
- **Torque does:** It keeps each absolute encoder's voltage as that pod's zero.
- **Robot moves itself:** No.
- **Why by hand:** An absolute encoder's zero depends on how it was mounted, and only a person can see that a wheel is truly straight.

### M4 and M5. Each swerve pod

- **Where:** Calibrate → Mechanisms → Chassis → the pod's step (`bPod` and `check`, `ui/sim-chassis-cal.js:386-393` and `401`; the tune, `ui/sim-chassis-cal.js:492-612`; the answers, `ui/sim-chassis-cal.js:720-725`).
- **By hand:**
  - M4: Pick Allowed past the target and Allowed short of it, press Tune it · 2 min, and keep clear.
  - M5: Press Turn it left, look at the wheel, and answer Yes, left or No, it went right. Then do the same with Turn it right. On No, Torque swaps that pod's directions, and you check again.
  - The pod's drive motor is checked in Electronics (E5). A button sends you there.
- **Torque does:** M4 measures the pod's friction and speed both ways, then snaps it to 90°, 45° and 30° each way, faster each time, and keeps the fastest gains that land and hold. It stops by itself if the live readings stop for 3 s.
- **Robot moves itself:** Yes. The step says to put the robot on a stand so its wheels are off the ground (`ui/sim-chassis-cal.js:400`).
- **Why by hand (M5):** The encoder says the wheel reached a quarter turn. Only a person can see whether that was to the robot's left.

### M6. All wheels together

- **Where:** Calibrate → Mechanisms → Chassis → All wheels together (`ui/sim-chassis-cal.js:402-409`; the move, `goMove`, `ui/sim-chassis-cal.js:625-633`).
- **By hand:** For each of Drive forward, Drive backward, Slide left or Turn left, and Slide right or Turn right, press the button, watch every wheel, and answer Yes, all of them or No, one did not. On No, recheck that motor in Electronics. This step stays locked until every drive motor's direction is answered in Electronics.
- **Torque does:** It drives every wheel at a third of its power for about a second. On a swerve, it first points every pod the way it goes.
- **Robot moves itself:** Yes. Keep it on the stand.

### M7. IMU tuning **(changing now)**

- **Where:** Calibrate → Mechanisms → Chassis → IMU tuning (`bImu`, `ui/sim-chassis-cal.js:437-443`; the run, `runTest` and `runTurn`, `ui/sim-chassis-cal.js:652-670`; the result, `takeTurnResult`, `ui/sim-chassis-cal.js:637-647`). At `05b84f5`, Run test still opens the hand-turn window first (`ui/sim-chassis-cal.js:654`, `676`). That hand turn moves to Electronics (E12).
- **By hand:** Pick A turn has to end within. Put the robot on the floor with room to spin, and press Run test. After that nothing is done by hand.
- **Torque does:** Torque Debug turns the robot by itself at full power. When a turn misses, it drops 5% and tries again, down to 50%, and keeps the first power that lands every time. If the robot turned right when asked to turn left, Torque swaps the left and right drive motors in Setup.
- **Robot moves itself:** Yes, it spins on the spot on the floor. The robot needs room to turn, and the person keeps clear.
- **Applies to:** Robots whose heading comes from the Control Hub's IMU (drive encoders, odometry pods, IMU only) or from a Pinpoint (`imuTuned`, `ui/sim-chassis-cal.js:59-60`), and only those with no steering encoders.

### M8. IMU tuning → Check it

- **Where:** Calibrate → Mechanisms → Chassis → IMU tuning → Check it (`checkBody`, `ui/sim-chassis-cal.js:435-436`; the answers, `answerCheck` and `mirrored`, `ui/sim-chassis-cal.js:700-715`).
- **By hand:** Press Check it · 4 quarter turns. Watch it turn left, back, right and back, then answer Yes, left first, and it stops on target, It turned right first, or It misses or wobbles.
- **Robot moves itself:** Yes.
- **Why by hand:** The IMU reads its own turns. Only a person can see whether the robot really faces the way the heading says. The brief for the IMU change does not say whether this check stays, so check it after the change lands.

### M9 to M12. Position (odometry pods, Pinpoint, OTOS)

- **Where:** Calibrate → Mechanisms → Position (`STEPS`, `ui/sim-sensor-cal.js:111-115`; `paint`, `ui/sim-sensor-cal.js:157`; the maths, `finish` and `use`, `ui/sim-sensor-cal.js:72-96`). It shows only for two pods, three pods, a Pinpoint with pods or an OTOS. Drive encoders and IMU-only robots get a line saying there is nothing to calibrate.
- **By hand:**
  - M9, Push it forward: Line the back of the robot up with a tile seam, press Start, push it straight forward 48 in (two tiles), and press Done.
  - M10, Push it left: Line one side up with a tile seam, press Start, push it straight left 48 in without turning, and press Done.
  - M11, Spin it in place (pods and Pinpoint, not OTOS): Press Start, turn it on the spot counterclockwise a few whole turns (5 is plenty), keeping its centre where it was, and press Done. The page says to do IMU tuning first, because the spin uses the heading.
  - M12: Read each result and press Use to keep it.
- **Torque does:** It works out which way each pod counts and its scale, the OTOS's linear scalar, and where each pod sits from the turn centre.
- **Robot moves itself:** No. The robot is on the floor and the person pushes it.
- **Why by hand:** The known distance is the tiles. Driving the robot would bring in wheel slip, which is what is being measured against.

### No manual step: the hub's mounting and drift

While live readings run with the robot sitting still, Torque reads how each hub is mounted from gravity (`mountStart`, `ui/sim-sensor-cal.js:136-146`, started at `ui/sim-sensor-cal.js:155`). It also measures heading drift over 30 s in which the robot is not turned (`driftWatch`, `ui/sim-sensor-cal.js:66-70`). Neither has a button, and neither is shown at `05b84f5` (see Gaps).

## Mechanisms: each mechanism

Each mechanism from Setup → Mechanisms gets a row of steps, called gates in the code. Each gate opens once the one before it passes (`calGates`, `ui/simulation.js:4813-4830`; each gate's panel, `calPanel`, `ui/simulation.js:4832-4880`). The list comes from the game's shooters and intakes, plus every moving part in the robot's model that has an actuator (`calMechList`, `ui/simulation.js:4776-4788`).

Which gates a mechanism gets follows its template. The template is picked from the mechanism's type, then changed by what its wiring can measure (`TEMPLATES`, `TYPE_TEMPLATE` and `templateOf`, `ui/sim-tune.js:47-73`). For example, a lift with no encoder becomes blind, and a claw servo with a feedback wire becomes servo-with-feedback. A mechanism that has sensors but nothing measuring its motion becomes threshold sensing (`ui/simulation.js:4779`).

| Template | Types (from `ui/sim-mechanism-types.js`) | Manual gates |
|---|---|---|
| Gravity-loaded position | Lift, scissor lift, lead screw, rack and pinion, double reverse four-bar, arm, pivoting slide, elbow, four-bar, virtual four-bar, transfer arm, catapult, hang hook, winch, tape measure, forks, stilts, righting arm, capping arm, pivoting shooter, your own pivot | Link, Direction, Units, Zero, Range, Feedforward (with gravity), Feedback, Save |
| Free or wrapping position | Linear slide, turret, spindexer, Geneva indexer, swerve steering (as a part), base or waist, SCARA joint, gantry, delta arm, your own slide | The same as gravity-loaded, with a friction-only Feedforward |
| Velocity | Flywheel, roller intake, roller claw, conveyor, feeder wheels, spinner, spindle, propeller, your own spinner | Link, Direction, Units, Feedforward (five speeds), Feedback, Save |
| Servo with feedback | Claw, parallel gripper, drop-down intake, wrist, wrist roll, differential wrist, kicker, gate, linkage extension, hood, mini turret, neck, finger, fold-out arm, Stewart leg | Link, Direction, Units, Zero, Range, Feedback (Check arrival), Save |
| Blind actuator | Bucket, spring launcher, brake or ratchet, retracting odometry, hip, knee, ankle, car-like steering, piston, suction gripper, goal grabber, hopper, diverter, ramp, knocker arm, sweeper arm, pole guide, dropper, button pusher, shifter, drop-down wheels | Link, Direction ("you are the sensor"), Range, Save |
| Threshold sensing | Passive gripper, and any mechanism with sensors but no feedback | Link, Thresholds, Save |
| Drivetrain and localization | Drive wheel, odometry pod, camera pan or tilt | Link, Direction ("The guided check passed"), Save |

Thresholds (M20) is added to any template whose mechanism has a piece or home sensor, or a colour, distance, touch, limit or magnetic sensor (`calDeps`, `ui/simulation.js:4790-4791`). Pneumatics, propellers and suction are marked not FTC-legal and are for simulation only (`ILLEGAL`, `ui/sim-tune.js:65`).

The mechanism library (`ui/sim-mech-library-data.js`) only supplies starting numbers for these types, marked as estimates. It adds no Calibrate step of its own.

### M13. Link

- **Where:** Calibrate → Mechanisms → the mechanism → Link (`ui/simulation.js:4836-4839`).
- **By hand:** For each part Setup lists, pick the device in the robot's configuration that it is, then press These are its ports. If the device is not there, use Change what it runs on in Setup or Add a device in Configure.
- **Robot moves itself:** No.

### M14. Direction

- **Where:** Calibrate → Mechanisms → the mechanism → Direction (`ui/simulation.js:4840-4844`; the pulse, `ui/simulation.js:4934`; the answer, `ui/simulation.js:4935`).
- **By hand:** Press Run it briefly and watch (or Move it a little and watch for a servo), then answer That's its positive way (up, spinning to shoot or take in, or out, open or left, by template) or That was backwards. A blind actuator has no sensor, so you are the sensor. For the drivetrain-and-localization template, you press The guided check passed.
- **Torque does:** It runs a motor or continuous servo at 25% power for 0.4 s, or moves a servo to 0.6, and watches every input. It picks the reading that moved most as this mechanism's sensor.
- **Robot moves itself:** Yes, a short pulse. It needs live readings and asks for the robot on a stand (`calNeedLive`, `ui/simulation.js:4812`).

### M15. Units

- **Where:** Calibrate → Mechanisms → the mechanism → Units (`ui/simulation.js:4845-4852`; the actions, `ui/simulation.js:4936-4941`).
- **By hand:**
  - With an encoder: Check or type Counts a sensor turn and Sensor turns per mechanism turn. Pick Degrees or Millimetres. For millimetres, type the spool or pulley diameter and the cascade stages. To check it, press Mark here, move the mechanism a distance you can measure, type It really moved, and press Check. If it is more than 2% off, Use the measured ratio corrects it.
  - With an analog sensor (absolute encoder, Axon feedback, potentiometer): Move it to a known angle, type it as First angle, and press Capture the first. Do the same for Second angle, well apart from the first.
  - Press Use these units.
- **Robot moves itself:** No. The person moves it, by hand or with its slider in Calibrate → Debug.
- **Why by hand:** Gear ratios, spool sizes and true angles are on the robot, not in the configuration.

### M16. Zero

- **Where:** Calibrate → Mechanisms → the mechanism → Zero (`ui/simulation.js:4853-4855` and `4942`).
- **By hand:** Put the mechanism where zero is: on its home switch, where its absolute sensor should read 0, or where it starts (or gently against its stop). Press Set zero here, do it three times to show it repeats, then press Zero is good.
- **Robot moves itself:** No.

### M17. Range

- **Where:** Calibrate → Mechanisms → the mechanism → Range (`ui/simulation.js:4856-4858` and `4943`).
- **By hand:** Move it slowly to each end, by hand or by holding its slider in Calibrate → Debug. Press Set low limit here and Set high limit here a little inside each hard stop, then press Range is right.
- **Robot moves itself:** Only if you drive it from Debug.
- **Why by hand:** Running into a hard stop to find it can break the mechanism.

### M18. Feedforward

- **Where:** Calibrate → Mechanisms → the mechanism → Feedforward (`ui/simulation.js:4859-4862`; `calRamp`, `ui/simulation.js:4897-4911`).
- **By hand:** Press Run the ramp, keep clear, and press Use these when the fit is good (R² of 0.95 or better).
- **Torque does:** For a velocity mechanism, it runs at five powers from 20% to 80% and fits kS and kV. For a position mechanism, it raises the power 1% at a time until the mechanism moves up, then lowers it until it moves down, and works out kG and kS. It stops at the Range limits.
- **Robot moves itself:** Yes, up to 80% power. Keep hands clear.

### M19. Feedback

- **Where:** Calibrate → Mechanisms → the mechanism → Feedback (`ui/simulation.js:4863-4868`; `calStep`, `ui/simulation.js:4913-4921`; arrival, `ui/simulation.js:4947-4948`).
- **By hand:**
  - Motor: Press Suggest gains or type kP, kI, kD (and kF, kS and kG where shown), the tolerance and the step's from and to. Press Run the step on the robot, compare the robot's line with the simulated one on the plot, and press It settles: use these.
  - Servo with feedback: Type the tolerance, press Check arrival, and press It arrives.
- **Torque does:** Torque Debug runs its own loop to the target and records 3 s of readings. For a servo, it sends it to 0.3 and to 0.7 and checks that its feedback holds still at each.
- **Robot moves itself:** Yes.

### M20. Thresholds

- **Where:** Calibrate → Mechanisms → the mechanism → Thresholds (`ui/simulation.js:4869-4872` and `4951-4952`).
- **By hand:** Pick the Reading. Press Capture without with no piece there (or the switch released), then Capture with while holding a piece where it belongs (or the switch pressed). Each capture takes one second. If the two groups do not overlap, press Use this threshold. If they overlap, move the sensor closer or change its gain.
- **Robot moves itself:** No.
- **Why by hand:** Someone has to put the game piece in.

### M21. Save

- **Where:** Calibrate → Mechanisms → the mechanism → Save (`ui/simulation.js:4873-4877` and `4953`).
- **By hand:** Press Save as calibrated. Show the constants file gives the Java to copy. Torque records the battery voltage and the date.
- **Robot moves itself:** No.

### M22. Settings the simulation runs on

- **Where:** Calibrate → Mechanisms → Simulation settings (`calMechanisms`, `ui/simulation.js:4629-4655`).
- **By hand:** These are typed numbers, and nothing measures them for you:
  - Shooter: Target speed, Encoder ticks a turn, Spin-up time, At speed within, Speed lost each shot, Hood angle. Also the Hood angle by flywheel speed points: an RPM, a hood angle and a servo position each, found by taking test shots (`ui/simulation.js:4636-4643`).
  - Turret: Turn speed, Furthest right, Furthest left, and ticks a degree or the servo's centre and travel (`ui/simulation.js:4645`).
  - Transfer and feeder: Intake to shooter, Next piece up, Feeder power, Push time, and each servo feeder's feed and rest positions (`ui/simulation.js:4647`).
  - Each intake: Roller power, and for a ramp or kicker, its times and servo positions down and up (`ui/simulation.js:4648`).
  - Moving parts: Low stop, High stop, Speed and each named position (`ui/simulation.js:4653`).
- **Robot moves itself:** No.

## Nearby: Calibrate → Camera

Cameras are not in Electronics or Mechanisms. They have their own tab, and the USB devices list is in Calibrate → Debug (`ui/simulation.js:386`, `4807`). For reference, these are its by-hand steps:

| Where | By hand | Robot moves itself |
|---|---|---|
| Camera → Find the best settings (`ui/sim-camera.js:341`, `332-336`) | Hold an AprilTag where the robot will see it before pressing. | No (only the camera's settings change) |
| Camera → Measure this lens (`ui/sim-camera.js:343-346`) | Hold one full-size tag flat and square to the camera, measure from the lens to the tag with a tape measure, type the distance, press Measure and hold still. | No |
| Camera → Limelight (`LIME_STEPS`, `ui/sim-camera.js:132`) | Calibrate it in the Limelight's own web page: print a ChArUco board, take 25 to 50 snapshots, aim for under 1 pixel of error, then plug it back into the blue port. | No |

The USB devices list in Calibrate → Debug numbers what a student has to do for each device, such as moving it to the blue port (`steps`, `ui/sim-usb-devices.js:26`).

## Gaps

These are kinds that Calibrate offers no step for, or places where the code says something is not built.

1. **Differential swerve has no module steps.** Torque cannot write its TeleOp: "A differential swerve needs its own calibration (each module's angle from its two motors) … that is not built yet" (`ui/sim-chassis-teleop.js:409`). In the chassis steps, it has no steering servos, so it gets no Point the wheels straight and no pod steps. All wheels together drives all its motors forward together with no module angle (`togetherMoves`, `ui/sim-chassis-cal.js:47-52`). IMU tuning is offered, because it has no steering encoders (`ui/sim-chassis-cal.js:375`), but it turns with the mecanum mix, which is not how a differential module turns (`wheelPowers`, `ui/sim-chassis-teleop.js:398-399`).
2. **Swerve, coaxial swerve and kiwi swerve get no IMU tuning.** The step is left out whenever a robot has steering encoders (`ui/sim-chassis-cal.js:375`, `763`), so their turning in autonomous is never tuned on the robot.
3. **An OTOS's heading is never calibrated.** IMU tuning only runs for a Control Hub IMU or a Pinpoint (`imuTuned`, `ui/sim-chassis-cal.js:59-60`). The Spin it off a wall step that would set the OTOS's angular scalar is in the code (`STEPS.turns`, `ui/sim-sensor-cal.js:112`), but the heading section that holds it is not drawn (`ui/sim-sensor-cal.js:159-160`).
4. **The hub's mounting, when gravity cannot decide, has nowhere to show.** Torque reads the mounting from gravity by itself. When more than one mounting fits, it offers buttons to pick the USB end, but those buttons are in the heading section, which is not drawn (`mountHtml`, `ui/sim-sensor-cal.js:149-151`; left out at `ui/sim-sensor-cal.js:160`). The drift result is in the same section and is not shown either.
5. **How far it rolls and Where it is on the field are built but not offered.** Their steps and buttons exist (`bRoll`, `ui/sim-chassis-cal.js:445`; `b3`, `ui/sim-chassis-cal.js:413`), but `states` never lists them (`ui/sim-chassis-cal.js:372-376`). Drive-encoder robots therefore keep the motor's and wheel's nominal ticks an inch.
6. **Odometry pods on motor ports get no check in Electronics.** Only a Pinpoint's pods have a by-hand roll check (`BY_HAND`, `ui/sim-links.js:97-99`). A pod on a motor port shows as a motor, and Move it does nothing a pod can feel. Pods are only checked later, in Mechanisms → Position.
7. **OctoQuad readings never arrive.** Electronics expects eight encoder readings from an OctoQuad (`I2C.octoquad`, `ui/sim-links.js:29`), but Torque Debug has no OctoQuad reading. It files any I2C device it does not know as "other", with no readings (`src/onbot/TorqueDebug.java:102`), so an OctoQuad's check cannot pass. You can only skip it.
8. **navX and other I2C gyros are not read.** Torque Debug reads only devices of the SDK's `IMU` class (`src/onbot/TorqueDebug.java:91`). Anything else on I2C becomes "other" (`src/onbot/TorqueDebug.java:102`), so it gets no Electronics row, no hand turn and no IMU tuning.
9. **LEDs have no Calibrate step.** Torque Debug finds LEDs, Blinkins and SparkFun LED sticks and can switch them on and off (`src/onbot/TorqueDebug.java:89-90`, `103`, `355`). Electronics does not list them, because they have no reading and are not motors or servos (`rows`, `ui/sim-links.js:237-238`).
10. **A blind actuator's Range step looks like it cannot pass.** The blind template keeps Range, but Set low limit here and Set high limit here read the mechanism's sensor and do nothing when it has none (`ui/simulation.js:4943`, `calUnitsNow` at `4810`, `calKey` at `4793`). A servo with no feedback has no reading, so its limits never get set. This was read from the code, not tried on a robot, so check it before relying on it.
11. **The drivetrain-and-localization template is a press, not a check.** Its Direction step only has The guided check passed (`ui/simulation.js:4841-4843`). This applies to a drive wheel, an odometry pod, and also a camera pan or tilt, which then gets no Units, Zero or Range.
12. **The game's shooters and intakes only exist for BIOBUZZ.** Flywheels, hoods, feeders and intakes become mechanisms only when the game's mechanisms are on (`m.enabled`, `ui/simulation.js:4780-4785`). Other moving parts come from the robot's model, and only once each has a motor or servo in Setup. A part without one is named in a note and not listed (`ui/simulation.js:4821-4822`).
13. **Pneumatics, propellers and suction are simulation only.** They are not FTC-legal, so their steps are for the simulator (`ILLEGAL`, `ui/sim-tune.js:65`).
