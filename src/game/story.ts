import type { MissionStep } from '../types/fleet';

export const STORY = {
  briefing: {
    situation: 'Hostile blockade has sealed the Strait of Hormuz, trapping merchant vessels.',
    vessel: 'INS Kolkata (D63) — Guided Missile Destroyer.',
    missionAim:
      'Breach the patrol line, destroy the shield relay buoys, and sink the drone Mother-Craft to reopen the sea lane.',
  },
  objectives: {
    1: {
      title: (kills: number, total: number) => `Clear Patrol Line (${kills}/${total})`,
      subText: 'Sink enemy boats to charge BrahMos',
    },
    2: {
      title: (kills: number, total: number) => `Destroy Relay Buoys (${kills}/${total})`,
      subText: 'Drop Mother-Craft shield • Use [4] SONAR for mines',
    },
    3: {
      title: () => 'Sink Mother-Craft',
      subText: 'Shield offline • Use [F] BRAHMOS to finish',
    },
  },
  dispatches: {
    launch:
      'WESTERN NAVAL HQ: "INS Kolkata, you are cleared to engage. Break the patrol line and open the strait."',
    step1Cleared:
      'INTEL OFFICER: "Patrol line breached! Relay buoys ahead are powering the flagship\'s shield. Ping mines [4] and destroy them."',
    oneBuoyLeft:
      'COMMS: "One relay buoy down. Shield integrity dropping—take out the final buoy."',
    step2Cleared:
      'WEAPONS OFFICER: "Relay network offline! Mother-Craft shield is DOWN. BrahMos [F] is authorized—sink her."',
    bossPhaseB:
      'INTEL OFFICER: "Direct hit! Flagship is severely damaged and launching reserve drones. Finish it!"',
    victory:
      'WESTERN NAVAL HQ: "Target neutralized. Strait of Hormuz is clear for merchant traffic. Well done, INS Kolkata."',
  },
  debrief: {
    victoryTitle: 'BLOCKADE BROKEN',
    victoryOutcome: 'Sea lane reopened — merchant convoy safely cleared the Strait.',
    defeatTitle: 'VESSEL DISABLED',
    defeatRadio: '"INS Kolkata forced to withdraw. Re-engage when ready."',
    defeatButton: 'RETRY MISSION',
    phaseLabels: {
      1: 'Reached Step 1: Patrol Line',
      2: 'Reached Step 2: Relay Buoys',
      3: 'Reached Step 3: Mother-Craft',
    } as Record<MissionStep, string>,
  },
  stage2: {
    title: 'STAGE 2: CONVOY ESCORT',
    tagline: 'Escort MT Desh Vaibhav & MT Swarna Jayanti to the Safe Zone.',
    objectiveTitle: (progress: number) => `Escort Convoy to Safe Zone (${progress}%)`,
    objectiveSubText: 'Clear mines with [4] SONAR • Intercept boats, drones & missiles',
    launchDispatch:
      'WESTERN NAVAL HQ: "Convoy forming up. Escort MT Desh Vaibhav and MT Swarna Jayanti safely to the extraction zone."',
    victoryTitle: 'SAFE PASSAGE SECURED',
    victoryOutcome: 'Merchant convoy reached the Extraction Zone intact. Sea lane operational.',
    defeatConvoyLost: 'CONVOY LOST — ALL MERCHANT TANKERS SUNK',
  },
} as const;
