import { contextBridge, ipcRenderer } from "electron";

import type { GpuProcessGoneReport, HyperionApi } from "./api";
import { compileBudgetFromArgv } from "./compileBudgetLaunch";
import { developmentBuildFromArgv } from "./developmentBuildLaunch";
import { dockMember } from "./dockApi";
import { framePacingFromArgv } from "./framePacingLaunch";
import { geometryFromArgv } from "./geometryLaunch";
import { graphicsLaunchFromArgv, subscribeGpuProcessGone } from "./graphicsLaunch";
import { performanceThreadsFromArgv } from "./machineLaunch";
import { perfMember } from "./perfApi";
import { planetViewerFromArgv } from "./planetViewerLaunch";
import { qualityFromArgv } from "./qualityLaunch";
import { serverUrlFromArgv } from "./serverUrl";
import { spikeMember } from "./spikeApi";
import { stillsApi } from "./stillsApi";
import { surfaceFromArgv } from "./surfaceLaunch";
import { viewsCheckMember } from "./viewsCheckApi";

const graphicsLaunch = graphicsLaunchFromArgv(process.argv, process.platform);
const geometry = geometryFromArgv(process.argv);
const compileBudget = compileBudgetFromArgv(process.argv);
const surface = surfaceFromArgv(process.argv);

const api: HyperionApi = {
  platform: process.platform,
  surface,
  serverUrl: serverUrlFromArgv(process.argv),
  graphics: {
    launchMode: graphicsLaunch.launchMode,
    gpuTiming: graphicsLaunch.gpuTiming,
    // One fixed channel; no channel name crosses the bridge.
    onGpuProcessGone(listener: (event: GpuProcessGoneReport) => void): () => void {
      return subscribeGpuProcessGone(ipcRenderer, listener);
    },
  },
  setting: qualityFromArgv(process.argv),
  framePacing: framePacingFromArgv(process.argv),
  performanceThreads: performanceThreadsFromArgv(process.argv),
  planetViewer: planetViewerFromArgv(process.argv),
  developmentBuild: developmentBuildFromArgv(process.argv),
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  // Only a spike's or a check's launch that gave `--geometry` has an override (plan R14).
  ...(geometry === null ? {} : { geometry }),
  // Only a spike's or a check's launch that gave `--compile-budget` has one (plan R14).
  ...(compileBudget === null ? {} : { compileBudget }),
  // Only a `--descent-spike` launch has the spike's functions (R05.T13.c).
  ...spikeMember(process.argv, {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    privateKib: async () => (await process.getProcessMemoryInfo()).private,
  }),
  // Only a `--perf-run` launch has perf mode's functions (plan R12, R12.T4.b).
  ...perfMember(process.argv, {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  }),
  // Only a `--views-check` launch has the several-views check's functions (R07.T20).
  ...viewsCheckMember(process.argv, {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  }),
  // Every launch keeps its stills (plan R11, R11.T10.c); no channel name crosses the bridge.
  stills: stillsApi({ invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args) }),
  // The main window's dock alone has the dock's functions (plan W02, W02.T7.a).
  ...dockMember(surface, {
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    on: (channel, listener) => {
      ipcRenderer.on(channel, listener);
    },
    removeListener: (channel, listener) => {
      ipcRenderer.removeListener(channel, listener);
    },
  }),
};

contextBridge.exposeInMainWorld("hyperion", api);
