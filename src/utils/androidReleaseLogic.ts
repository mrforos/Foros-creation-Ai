export type AndroidReleaseTarget = 'signed_aab' | 'signed_apk' | 'both';

export interface LocalBinaryArtifactStatus {
  exists: boolean;
  verified: boolean;
  filename: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string | null;
  updatedAt: string | null;
}

export interface LocalBuildState {
  status: 'idle' | 'running' | 'success' | 'failed';
  target: AndroidReleaseTarget | null;
  compilationStatus: string;
  apkStatus: string;
  aabStatus: string;
  signingStatus: string;
  error: string | null;
  updatedAt: string | null;
}

export interface AndroidReleaseEnvironmentInfo {
  appName: string;
  applicationId: string;
  versionName: string;
  versionCode: number;
  compileSdk: number;
  minSdk: number;
  targetSdk: number;
  androidProjectPresent: boolean;
  releaseWorkflowPresent: boolean;
  releaseScriptPresent: boolean;
  signingConfigured: boolean;
  signingSource: 'keystore.properties' | 'environment' | 'missing';
  localToolchain: {
    javaInstalled: boolean;
    androidSdkInstalled: boolean;
    gradleRunnable: boolean;
    reason: string;
  };
  localArtifacts: {
    apk: LocalBinaryArtifactStatus;
    aab: LocalBinaryArtifactStatus;
  };
  localBuild: LocalBuildState;
  sourceArchiveFilename: string;
}

export interface AndroidWorkflowArtifact {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string;
}

export interface AndroidWorkflowRun {
  id: number;
  runNumber: number;
  status: string;
  conclusion: string | null;
  event: string;
  headBranch: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  artifacts: AndroidWorkflowArtifact[];
}

export interface ResolvedCiDownloadArtifacts {
  run: AndroidWorkflowRun | null;
  apkArtifact: AndroidWorkflowArtifact | null;
  aabArtifact: AndroidWorkflowArtifact | null;
  bundleArtifact: AndroidWorkflowArtifact | null;
}

export function normalizeReleaseTarget(raw: unknown): AndroidReleaseTarget {
  if (raw === 'signed_aab' || raw === 'aab') return 'signed_aab';
  if (raw === 'signed_apk' || raw === 'apk') return 'signed_apk';
  return 'both';
}

export function getExpectedOutputFiles(target: AndroidReleaseTarget): string[] {
  const apk = 'Foros-Creation-AI-1.0.0-release.apk';
  const aab = 'Foros-Creation-AI-1.0.0-release.aab';
  if (target === 'signed_apk') return [apk, 'build-report.txt', 'release-information.txt'];
  if (target === 'signed_aab') return [aab, 'build-report.txt', 'release-information.txt'];
  return [apk, aab, 'build-report.txt', 'release-information.txt'];
}

export function getGradleTaskForTarget(target: AndroidReleaseTarget): string {
  if (target === 'signed_apk') return 'generateSignedApk';
  if (target === 'signed_aab') return 'generateSignedAab';
  return 'generateSignedRelease';
}

export function getCliCommandForTarget(target: AndroidReleaseTarget): string {
  if (target === 'signed_apk') return './build-signed-release.sh apk';
  if (target === 'signed_aab') return './build-signed-release.sh aab';
  return './build-signed-release.sh both';
}

export function findLatestCiDownloadArtifacts(
  runs: AndroidWorkflowRun[],
): ResolvedCiDownloadArtifacts {
  const successfulRuns = runs.filter(
    (r) => r.status === 'completed' && r.conclusion === 'success' && r.artifacts.some((a) => !a.expired),
  );
  if (successfulRuns.length === 0) {
    return { run: null, apkArtifact: null, aabArtifact: null, bundleArtifact: null };
  }

  for (const run of successfulRuns) {
    const active = run.artifacts.filter((a) => !a.expired);
    const apkArtifact = active.find((a) => a.name === 'foros-release-apk') ?? null;
    const aabArtifact = active.find((a) => a.name === 'foros-release-aab') ?? null;
    const bundleArtifact = active.find((a) => a.name === 'Foros-Creation-AI-Release') ?? null;
    if (apkArtifact || aabArtifact || bundleArtifact) {
      return { run, apkArtifact, aabArtifact, bundleArtifact };
    }
  }

  return { run: null, apkArtifact: null, aabArtifact: null, bundleArtifact: null };
}

export function isAndroidArchivePathAllowed(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..')) return false;
  const blockedSegments = ['/build/', '/.gradle/', '/.idea/', '/captures/', '/__pycache__/'];
  const padded = `/${normalized}/`;
  if (blockedSegments.some((seg) => padded.includes(seg))) return false;
  if (/\.(jks|keystore|pk8|p12|apk|aab|iml)$/i.test(normalized)) return false;
  if (normalized.endsWith('/keystore.properties') || normalized === 'keystore.properties') return false;
  if (normalized.endsWith('/local.properties') || normalized === 'local.properties') return false;
  return (
    normalized.startsWith('android-app/') ||
    normalized === '.github/workflows/android-release.yml'
  );
}
