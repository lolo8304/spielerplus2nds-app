import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import axios from 'axios'
import {
  AcademicCapIcon,
  ArrowPathIcon,
  ArrowTopRightOnSquareIcon,
  ChevronDownIcon,
  ClipboardDocumentIcon,
  DocumentArrowDownIcon,
  FolderIcon,
  PlayIcon,
  TrophyIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'

type Team = 'B' | 'C' | 'Da' | 'Db' | 'Dc' | 'Dd' | 'E' | 'F' | 'G'

type AppConfig = {
  title: string
  dataFolder: string
  downloadFolder: string
  teams: Team[]
  downloadPatterns: string[]
  seasons: string[]
  defaultSeason: string
}

type DownloadFile = {
  name: string
  path: string
  size: number
  modifiedAt: string
  pattern: string
  guess?: DownloadGuess
}

type DownloadGuess = DownloadGuessCandidate & {
  candidates: DownloadGuessCandidate[]
}

type DownloadGuessCandidate = {
  targetId: string
  team: Team
  subteam?: string
  name: string
  folder: string
  file: string
  pattern: string
  score: number
  sameRowsPercent: number
  existingRowsMatchedPercent: number
  downloadedRows: number
  existingRows: number
  matchingRows: number
  addedRows: number
  removedRows: number
  teamIds: string[]
  teamNames: string[]
}

type TeamStatus = {
  id: string
  team: Team
  subteam?: string
  name: string
  folder: string
  exists: boolean
  level: number
  counts: {
    players: number
    trainers: number
    assistants: number
    trainings: number
    tournaments: number
    summary: number
    files: number
  }
}

type WildcardEntry = {
  personNumber: string
  function: string
  date: string
  activityType: string
  name: string
}

type RosterWarning = {
  sourceTeam: string
  rosterTeams: string[]
  personNumber: string
  trainerName: string
  activities: Array<{ eventId: string; date: string; type: string; name: string }>
}

type GenerateResult = {
  season: string
  team: Team | 'All'
  targetId: string
  command: string
  run: {
    output: string
    importFile: {
      file: string
      records: number
    } | null
  }
  persons: {
    output: string
    missing: Array<{
      sourceTeam: string
      name: string
      dateOfBirth: string
    }>
  }
  events: {
    output: string
    missing: Array<{
      sourceTeam: string
      type: string
      date: string
    }>
  }
  certifications: {
    missing: Array<{
      sourceTeam: string
      personNumber: string
      trainerName: string
    }>
  }
  trainers: {
    missing: Array<{
      sourceTeam: string
      date: string
      eventTypes: string
      availableTrainers: string[]
    }>
  }
  rosterWarnings?: RosterWarning[]
  conflicts: Array<{
    sourceTeam: string
    trainer: string
    personNumber: string
    date: string
    time: string
    teams: Array<{
      team: string
      activityType: string
    }>
  }>
}

type GenerateRun = {
  result: GenerateResult | null
  error: string
}

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: () => Promise<{ name: string }>
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:3000',
})

const logoUrl = 'https://www.fcrww.ch/wp-content/uploads/2025/03/fcrww-lolo-400x400-1.jpg'
const allTargetId = '__all'
const chooseSeasonFolderValue = '__choose-season-folder'

function App() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [downloads, setDownloads] = useState<DownloadFile[]>([])
  const [teamStatuses, setTeamStatuses] = useState<TeamStatus[]>([])
  const [wildcards, setWildcards] = useState<WildcardEntry[]>([])
  const [rosterAudit, setRosterAudit] = useState<{ season: string; warnings: RosterWarning[] }>({ season: '', warnings: [] })
  const [season, setSeason] = useState('2026-2')
  const [selectedTarget, setSelectedTarget] = useState('')
  const [rowTargets, setRowTargets] = useState<Record<string, string>>({})
  const [status, setStatus] = useState('Loading workspace status')
  const [isDataLoading, setIsDataLoading] = useState(true)
  const [movingFile, setMovingFile] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [allGenerateRunning, setAllGenerateRunning] = useState(false)
  const [generateRuns, setGenerateRuns] = useState<Record<string, GenerateRun>>({})
  const [folderLabels, setFolderLabels] = useState<Record<string, string>>({})
  const [autoImportBestGuess, setAutoImportBestGuess] = useState(false)
  const autoImportEnabled = useRef(false)
  const autoImportInFlight = useRef(false)
  const [copiedTexts, setCopiedTexts] = useState<Record<string, boolean>>({})
  const copiedTextTimers = useRef(new Map<string, number>())

  useEffect(() => {
    const timers = copiedTextTimers.current
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
    }
  }, [])

  const seasonOptions = season
    ? Array.from(new Set([...(config?.seasons ?? ['2026-2']), season]))
    : config?.seasons ?? ['2026-2']
  const targetOptions = teamStatuses.filter((team) => team.exists)
  const selectedStatus = targetOptions.find((item) => item.id === selectedTarget)
  const selectedAll = selectedTarget === allTargetId
  const selectedTeamFolder =
    selectedTarget && selectedStatus?.folder ? selectedStatus.folder : ''
  const selectedGenerateTargetId = selectedAll
    ? allTargetId
    : selectedStatus
    ? selectedStatus.level > 0
      ? selectedStatus.team
      : selectedStatus.id
    : ''
  const selectedGenerateKey = selectedGenerateTargetId
    ? getGenerateKey(season, selectedGenerateTargetId)
    : ''
  const selectedGenerateRun = selectedGenerateKey ? generateRuns[selectedGenerateKey] : undefined
  const generateResult = selectedGenerateRun?.result ?? null
  const generateError = selectedGenerateRun?.error ?? ''
  const sortedMissingEvents = [...(generateResult?.events.missing ?? [])].sort(
    (left, right) =>
      left.sourceTeam.localeCompare(right.sourceTeam, undefined, { numeric: true }) ||
      left.type.localeCompare(right.type) ||
      eventDateSortKey(left.date).localeCompare(eventDateSortKey(right.date)),
  )
  const visibleRosterWarnings = rosterAudit.season === season
    ? rosterAudit.warnings.filter(warning => selectedAll || warning.sourceTeam === selectedStatus?.team)
    : []
  const hasMissingEntries = Boolean(
    generateResult &&
      (generateResult.persons.missing.length > 0 ||
        generateResult.events.missing.length > 0 ||
        (generateResult.trainers?.missing.length ?? 0) > 0 ||
        (generateResult.certifications?.missing.length ?? 0) > 0),
  )
  const controlsLocked = allGenerateRunning

  const allCounts = sumTeamCounts(targetOptions.filter((target) => target.level === 0))
  const counts = selectedAll ? allCounts : selectedStatus?.counts
  const summary = [
    {
      label: 'Players',
      value: counts?.players ?? 0,
      description: 'Players in total',
      detail: `Trainers: ${counts?.trainers ?? 0} · Assistants: ${counts?.assistants ?? 0}`,
    },
    {
      label: 'Trainings',
      value: counts?.trainings ?? 0,
      description: 'Total trainings from activities',
    },
    {
      label: 'Tournaments',
      value: counts?.tournaments ?? 0,
      description: 'Total tournaments from activities',
    },
    {
      label: 'Summary',
      value: counts?.summary ?? 0,
      description: 'Rows in *-to-import-1-all.csv',
    },
  ]

  const applyTeamStatuses = useCallback((statuses: TeamStatus[]) => {
    setTeamStatuses(statuses)
    setSelectedTarget((current) =>
      current === allTargetId || statuses.some((team) => team.id === current && team.exists)
        ? current
        : '',
    )
  }, [])

  const loadTeamStatuses = useCallback(async (activeSeason: string) => {
    setIsDataLoading(true)
    setStatus(`Loading ${activeSeason}`)
    try {
      const response = await api.get<TeamStatus[]>('/teams', {
        params: { season: activeSeason },
      })
      applyTeamStatuses(response.data)
      setStatus('Ready')
    } finally {
      setIsDataLoading(false)
    }
  }, [applyTeamStatuses])

  const loadDownloads = useCallback(async (activeSeason: string) => {
    const response = await api.get<DownloadFile[]>('/downloads', {
      params: { season: activeSeason },
    })
    setDownloads(response.data)
  }, [])

  const loadAll = useCallback(async () => {
    setIsDataLoading(true)
    setStatus('Loading workspace status')
    try {
      const configResponse = await api.get<AppConfig>('/config')
      const activeSeason = season || configResponse.data.defaultSeason
      const [downloadsResponse, teamsResponse, rosterResponse] = await Promise.all([
        api.get<DownloadFile[]>('/downloads', {
          params: { season: activeSeason },
        }),
        api.get<TeamStatus[]>('/teams', {
          params: { season: activeSeason },
        }),
        api.get<RosterWarning[]>('/roster-warnings', {
          params: { season: activeSeason },
        }),
      ])

      setRosterAudit({ season: activeSeason, warnings: rosterResponse.data })
      setConfig(configResponse.data)
      setSeason(activeSeason)
      setDownloads(downloadsResponse.data)
      applyTeamStatuses(teamsResponse.data)
      setStatus('Ready')
    } finally {
      setIsDataLoading(false)
    }
  }, [season, applyTeamStatuses])

  const loadWildcards = useCallback(async (activeSeason: string, targetId: string) => {
    if (!targetId || targetId === allTargetId) {
      setWildcards([])
      return
    }

    const response = await api.get<WildcardEntry[]>('/wildcards', {
      params: { season: activeSeason, targetId },
    })
    setWildcards(response.data)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    autoImportEnabled.current = autoImportBestGuess
  }, [autoImportBestGuess])

  useEffect(() => {
    if (config) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadTeamStatuses(season)
      void loadDownloads(season)
    }
  }, [config, loadDownloads, loadTeamStatuses, season])

  useEffect(() => {
    if (config) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadWildcards(season, selectedTarget)
    }
  }, [config, loadWildcards, season, selectedTarget])

  useEffect(() => {
    const source = new EventSource(`${api.defaults.baseURL}/downloads/events`)

    source.onmessage = () => {
      setStatus('Download folder updated')
      void loadDownloads(season)
    }

    source.onerror = () => {
      setStatus('Live watch disconnected; use refresh to poll')
    }

    return () => source.close()
  }, [loadDownloads, season])

  function getMoveTargetId(file: DownloadFile) {
    // Store only manual choices; otherwise preselect the latest API guess.
    const rowTargetId = rowTargets[file.name]

    if (rowTargetId !== undefined) {
      return rowTargetId
    }

    if (isActivityFile(file.name)) {
      return ''
    }

    if (file.guess) {
      return getGuessTargetId(file)
    }

    if (selectedAll) {
      return ''
    }

    return isStatisticsFile(file.name) ? selectedStatus?.team ?? '' : selectedTarget
  }

  function getGuessTargetId(file: DownloadFile) {
    if (!file.guess) {
      return ''
    }

    return isStatisticsFile(file.name) ? file.guess.team : file.guess.targetId
  }

  function shouldShowRowTarget(file: DownloadFile) {
    if (isStatisticsFile(file.name) || isActivityFile(file.name)) {
      return true
    }

    if (!selectedTarget || selectedAll) {
      return true
    }

    if (!file.guess) {
      return false
    }

    return selectedTarget !== getGuessTargetId(file)
  }

  function isExactDuplicate(file: DownloadFile) {
    return (
      !isActivityFile(file.name) &&
      file.guess?.sameRowsPercent === 100 &&
      file.guess.existingRowsMatchedPercent === 100
    )
  }

  async function moveFile(file: DownloadFile) {
    if (controlsLocked || isGenerating) {
      return
    }

    if (isExactDuplicate(file)) {
      setStatus(`${file.name} is already fully imported`)
      return
    }

    await moveFileToTarget(file, getMoveTargetId(file))
  }

  async function clearDownload(file: DownloadFile) {
    setMovingFile(file.name)
    setStatus(`Clearing ${file.name}`)

    try {
      const response = await api.post<{ downloads: DownloadFile[] }>('/downloads/clear', {
        filename: file.name,
        season,
      })
      setDownloads(response.data.downloads)
      setStatus(`Cleared ${file.name}`)
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ?? error.message
        : 'Clear failed'
      setStatus(Array.isArray(message) ? message.join(', ') : message)
    } finally {
      setMovingFile(null)
    }
  }

  async function moveFileToTarget(file: DownloadFile, targetId: string) {
    const target = targetOptions.find((item) => item.id === targetId)
    if (!targetId || targetId === allTargetId || !target) {
      setStatus('Choose a team folder for this file')
      return
    }

    if (isStatisticsFile(file.name) && target.level > 0) {
      setStatus('statistics-*.csv files can only be moved to the top-level team folder')
      return
    }

    setMovingFile(file.name)
    setStatus(`Moving ${file.name}`)

    try {
      const response = await api.post<{ downloads: DownloadFile[] }>('/downloads/move', {
        filename: file.name,
        targetId,
        season,
      })
      setDownloads(response.data.downloads)
      await loadTeamStatuses(season)
      const generateTargetId = target.level > 0 ? target.team : target.id
      setStatus(`Moved ${file.name} to ${season}/${targetId}; generating ${generateTargetId}`)
      await generate(generateTargetId)
      if (selectedAll) {
        setStatus(`Generated ${season}/${generateTargetId}; generating All`)
        await generate(allTargetId)
      }
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ?? error.message
        : 'Move failed'
      setStatus(Array.isArray(message) ? message.join(', ') : message)
    } finally {
      setMovingFile(null)
    }
  }

  useEffect(() => {
    if (
      !autoImportBestGuess ||
      autoImportInFlight.current ||
      controlsLocked ||
      isGenerating ||
      isDataLoading ||
      movingFile
    ) {
      return
    }

    const eligibleFiles = downloads
      .filter((download) => {
        const targetId = getGuessTargetId(download)
        const target = targetOptions.find((item) => item.id === targetId)

        return (
          !isActivityFile(download.name) &&
          download.guess &&
          download.guess.existingRowsMatchedPercent === 100 &&
          targetId &&
          target &&
          (!isStatisticsFile(download.name) || target.level === 0)
        )
      })
      .sort(
        (left, right) =>
          new Date(left.modifiedAt).getTime() - new Date(right.modifiedAt).getTime(),
      )
    const file =
      eligibleFiles.find((download) => getGuessTargetId(download) === selectedTarget) ??
      eligibleFiles[0]

    if (!file) {
      return
    }

    const targetId = getGuessTargetId(file)
    if (isExactDuplicate(file)) {
      return
    }

    if (selectedTarget !== targetId) {
      setStatus(`Selecting ${targetId} for ${file.name}`)
      setSelectedTarget(targetId)
      return
    }

    if (!autoImportEnabled.current) {
      return
    }

    autoImportInFlight.current = true
    void moveFileToTarget(file, targetId).finally(() => {
      autoImportInFlight.current = false
    })
  }, [
    autoImportBestGuess,
    controlsLocked,
    downloads,
    isDataLoading,
    isGenerating,
    movingFile,
    selectedTarget,
    targetOptions,
  ])

  async function generate(targetId = selectedGenerateTargetId) {
    if (isGenerating || controlsLocked) {
      return
    }

    const target = targetId === allTargetId ? null : targetOptions.find((item) => item.id === targetId)
    const runningAll = targetId === allTargetId

    if (!runningAll && (!target || target.level > 0)) {
      return
    }

    let targetLabel = 'All'
    if (!runningAll) {
      targetLabel = target?.team ?? targetId
    }
    const generateKey = getGenerateKey(season, targetId)
    setIsGenerating(true)
    if (runningAll) {
      setAllGenerateRunning(true)
    }
    setGenerateRuns((current) => ({
      ...current,
      [generateKey]: { result: null, error: '' },
    }))
    setStatus(`Generating ${season}/${targetLabel}`)

    try {
      const response = await api.post<GenerateResult>('/generate', {
        season,
        targetId,
      })
      setGenerateRuns((current) => ({
        ...current,
        [generateKey]: { result: response.data, error: '' },
      }))
      setRosterAudit(current => ({
        season,
        warnings: [
          ...(runningAll || current.season !== season ? [] : current.warnings.filter(warning => warning.sourceTeam !== target?.team)),
          ...(response.data.rosterWarnings ?? []),
        ],
      }))
      if (runningAll) {
        await loadTeamStatuses(season)
      }
      setStatus(`Generated ${season}/${targetLabel}`)
    } catch (error) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message ?? error.message
        : 'Generate failed'
      setGenerateRuns((current) => ({
        ...current,
        [generateKey]: {
          result: null,
          error: Array.isArray(message) ? message.join('\n') : message,
        },
      }))
      setStatus('Generate failed')
    } finally {
      setIsGenerating(false)
      if (runningAll) {
        setAllGenerateRunning(false)
      }
    }
  }

  function dismissMissingPerson(sourceTeam: string, name: string, dateOfBirth: string) {
    if (!selectedGenerateKey) {
      return
    }

    setGenerateRuns((current) => {
      const run = current[selectedGenerateKey]
      if (!run?.result) {
        return current
      }

      return {
        ...current,
        [selectedGenerateKey]: {
          ...run,
          result: {
            ...run.result,
            persons: {
              ...run.result.persons,
              missing: run.result.persons.missing.filter(
                (person) =>
                  person.sourceTeam !== sourceTeam ||
                  person.name !== name ||
                  person.dateOfBirth !== dateOfBirth,
              ),
            },
          },
        },
      }
    })
  }

  function copyKey(...parts: string[]) {
    return JSON.stringify([selectedGenerateKey, ...parts])
  }

  async function copyText(value: string, label: 'date' | 'first name' | 'last name', key: string) {
    try {
      await navigator.clipboard.writeText(value)
      setStatus(`Copied ${label} ${value}`)
      window.clearTimeout(copiedTextTimers.current.get(key))
      setCopiedTexts((current) => ({ ...current, [key]: true }))
      copiedTextTimers.current.set(key, window.setTimeout(() => {
        setCopiedTexts((current) => {
          const next = { ...current }
          delete next[key]
          return next
        })
        copiedTextTimers.current.delete(key)
      }, 20_000))
      return true
    } catch {
      setStatus(`Could not copy ${label} ${value}. Select the ${label} and copy it manually.`)
      return false
    }
  }

  function dismissMissingEvent(sourceTeam: string, type: string, date: string) {
    if (!selectedGenerateKey) {
      return
    }

    setGenerateRuns((current) => {
      const run = current[selectedGenerateKey]
      if (!run?.result) {
        return current
      }

      return {
        ...current,
        [selectedGenerateKey]: {
          ...run,
          result: {
            ...run.result,
            events: {
              ...run.result.events,
              missing: run.result.events.missing.filter(
                (event) =>
                  event.sourceTeam !== sourceTeam || event.type !== type || event.date !== date,
              ),
            },
          },
        },
      }
    })
  }

  function dismissMissingCertification(sourceTeam: string, personNumber: string) {
    if (!selectedGenerateKey) {
      return
    }

    setGenerateRuns((current) => {
      const run = current[selectedGenerateKey]
      if (!run?.result) {
        return current
      }

      return {
        ...current,
        [selectedGenerateKey]: {
          ...run,
          result: {
            ...run.result,
            certifications: {
              ...run.result.certifications,
              missing: run.result.certifications.missing.filter(
                (certification) =>
                  certification.sourceTeam !== sourceTeam ||
                  certification.personNumber !== personNumber,
              ),
            },
          },
        },
      }
    })
  }

  async function pickFolder(key: 'data' | 'download' | 'team') {
    if (controlsLocked) {
      return
    }

    const picker = (window as DirectoryPickerWindow).showDirectoryPicker

    if (!picker) {
      setStatus('Native folder picker is not supported in this browser')
      return
    }

    const handle = await picker()
    setFolderLabels((current) => ({ ...current, [key]: handle.name }))
    setStatus(`Selected ${handle.name}`)
  }

  async function pickSeasonFolder() {
    if (controlsLocked) {
      return
    }

    const picker = (window as DirectoryPickerWindow).showDirectoryPicker

    if (!picker) {
      setStatus('Native folder picker is not supported in this browser')
      return
    }

    const handle = await picker()
    setSeason(handle.name)
    setSelectedTarget('')
    setStatus(`Selected season folder ${handle.name}`)
  }

  function handleSeasonChange(value: string) {
    if (value === chooseSeasonFolderValue) {
      void pickSeasonFolder()
      return
    }

    setSeason(value)
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-950">
      <header className="border-b border-slate-300 bg-white">
        <div className="flex min-w-[1180px] items-center gap-5 px-6 py-4">
          <img src={logoUrl} alt="FCRWW" className="h-14 w-14 rounded object-cover" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h1 className="text-2xl font-semibold tracking-normal">{config?.title ?? 'FCRWW - SpielerPlus to NDS.'}</h1>
              <div className="flex items-center gap-2">
                <a
                  href="https://nds.baspo.admin.ch/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  NDS
                  <ArrowTopRightOnSquareIcon className="h-4 w-4" />
                </a>
                <a
                  href="https://www.spielerplus.de/site/select-team"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  SpielerPlus
                  <ArrowTopRightOnSquareIcon className="h-4 w-4" />
                </a>
              </div>
            </div>
            <p className="mt-1 text-sm text-slate-600">{status}</p>
          </div>
          <button
            type="button"
            disabled={controlsLocked}
            onClick={() => {
              setStatus('Refreshing folders')
              void loadAll()
            }}
            className="inline-flex h-10 items-center gap-2 rounded border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowPathIcon className="h-5 w-5" />
            Refresh
          </button>
        </div>
      </header>

      <main className="min-w-[1180px] px-6 py-5">
        <section className="grid grid-cols-[180px_minmax(280px,1fr)_minmax(300px,1fr)_minmax(300px,1fr)] gap-3 rounded border border-slate-300 bg-white p-4">
          <label className="block">
            <span className="text-xs font-semibold uppercase text-slate-500">Season folder</span>
            <select
              value={season}
              onChange={(event) => handleSeasonChange(event.target.value)}
              disabled={controlsLocked}
              className="mt-1 h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            >
              {seasonOptions.map((item) => (
                <option key={item}>{item}</option>
              ))}
              <option value={chooseSeasonFolderValue}>Choose folder...</option>
            </select>
          </label>

          <FolderField
            label="data-folder"
            value={folderLabels.data ?? config?.dataFolder ?? '/Users/Lolo/git/spielerplus2nds/data'}
            onPick={() => void pickFolder('data')}
            disabled={controlsLocked}
          />
          <FolderField
            label="download-folder"
            value={folderLabels.download ?? config?.downloadFolder ?? '/Users/Lolo/Downloads'}
            onPick={() => void pickFolder('download')}
            disabled={controlsLocked}
          />
          <div>
            <span className="text-xs font-semibold uppercase text-slate-500">team-folder</span>
            <div className="mt-1 grid grid-cols-[92px_minmax(0,1fr)_40px] gap-2">
              <select
                value={selectedTarget}
                onChange={(event) => setSelectedTarget(event.target.value)}
                disabled={controlsLocked}
                className="h-10 rounded border border-slate-300 bg-white px-2 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">No folder</option>
                {targetOptions.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.level > 0 ? `  ${target.name}` : target.name}
                  </option>
                ))}
              </select>
              <input
                readOnly
                value={folderLabels.team ?? selectedTeamFolder}
                className="h-10 min-w-0 rounded border border-slate-300 bg-slate-50 px-3 text-sm text-slate-700"
              />
              <IconButton
                label="Pick team folder"
                onClick={() => void pickFolder('team')}
                disabled={controlsLocked}
              />
            </div>
          </div>
        </section>

        <section className="mt-5 grid grid-cols-[220px_minmax(520px,1fr)_470px] gap-5">
          <aside className="rounded border border-slate-300 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold uppercase text-slate-500">Teams</h2>
            </div>
            <div
              className="divide-y divide-slate-200"
              onKeyDown={(event) => {
                if (controlsLocked || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
                event.preventDefault()
                const buttons = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-target-id]'),
                )
                const currentIndex = buttons.findIndex((button) => button === document.activeElement)
                const nextIndex = Math.max(
                  0,
                  Math.min(buttons.length - 1, currentIndex + (event.key === 'ArrowDown' ? 1 : -1)),
                )
                const nextButton = buttons[nextIndex]
                if (nextButton) {
                  setSelectedTarget(nextButton.dataset.targetId ?? '')
                  nextButton.focus()
                }
              }}
            >
              <button
                type="button"
                data-target-id={allTargetId}
                disabled={controlsLocked}
                onClick={() =>
                  setSelectedTarget((current) => (current === allTargetId ? '' : allTargetId))
                }
                className={`flex h-12 w-full items-center justify-between px-4 text-left text-base font-semibold ${
                  selectedAll ? 'bg-red-50 text-red-800' : 'hover:bg-slate-50'
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <span>All</span>
              </button>
              {targetOptions.map((target) => (
                <button
                  type="button"
                  key={target.id}
                  data-target-id={target.id}
                  disabled={controlsLocked}
                  onClick={() =>
                    setSelectedTarget((current) => (current === target.id ? '' : target.id))
                  }
                  className={`flex h-12 w-full items-center justify-between px-4 text-left text-base font-medium ${
                    selectedTarget === target.id ? 'bg-red-50 text-red-800' : 'hover:bg-slate-50'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span className={target.level > 0 ? 'pl-5 text-sm text-slate-700' : ''}>
                    {target.name}
                  </span>
                  <span className="text-xs text-slate-500">
                    {target.counts.files}
                  </span>
                </button>
              ))}
            </div>
          </aside>

          <section className="relative min-w-0">
            {isDataLoading && (
              <div className="absolute inset-0 z-20 flex items-start justify-center bg-slate-100/70 pt-24 backdrop-blur-[1px]">
                <div className="inline-flex items-center gap-3 rounded border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm">
                  <ArrowPathIcon className="h-5 w-5 animate-spin text-red-700" />
                  Loading data
                </div>
              </div>
            )}
            <div className="mb-4 flex items-center justify-between rounded border border-slate-300 bg-white px-4 py-3">
              <div>
                <h2 className="text-lg font-semibold">Folder {selectedTarget || 'none'}</h2>
                <p className="text-sm text-slate-600">
                  {selectedAll
                    ? `Overall output for ${season}`
                    : selectedTarget
                    ? selectedStatus?.exists
                      ? selectedStatus.folder
                      : 'Team folder not found yet'
                    : 'Choose a folder globally or per downloaded file'}
                </p>
              </div>
              {(selectedAll || (selectedStatus && selectedStatus.level === 0)) && (
                <button
                  type="button"
                  onClick={() => void generate()}
                  disabled={isGenerating || controlsLocked}
                  className="inline-flex h-10 items-center gap-2 rounded bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-wait disabled:bg-red-400"
                >
                  {isGenerating ? (
                    <ArrowPathIcon className="h-5 w-5 animate-spin" />
                  ) : (
                    <PlayIcon className="h-5 w-5" />
                  )}
                  {isGenerating ? 'Generating' : 'Generate'}
                </button>
              )}
            </div>

            <CollapsiblePanel title="Stats" storageKey="spielerplus2nds.stats.expanded">
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              {summary.map((item) => (
                <MetricPanel
                  key={item.label}
                  label={item.label}
                  value={item.value}
                  description={item.description}
                  detail={item.detail}
                />
              ))}
            </div>

            </CollapsiblePanel>

            <CollapsiblePanel
              title="Wildcards"
              storageKey="spielerplus2nds.wildcards.expanded"
              description="nds+anwesenheiten-always.csv"
            >
              {selectedTarget && !selectedAll ? (
                wildcards.length > 0 ? (
                  <div className="mt-3 overflow-hidden rounded border border-slate-200">
                    <div className="grid grid-cols-[110px_minmax(120px,1fr)_150px_150px_140px] bg-slate-50 px-3 py-2 text-xs font-semibold uppercase text-slate-500">
                      <span>nr</span>
                      <span>trainer</span>
                      <span>function</span>
                      <span>activity type</span>
                      <span>date</span>
                    </div>
                    <div className="divide-y divide-slate-200 text-sm">
                      {wildcards.map((entry, index) => (
                        <div
                          key={`${entry.personNumber}-${entry.activityType}-${entry.name}-${index}`}
                          className="grid grid-cols-[110px_minmax(120px,1fr)_150px_150px_140px] px-3 py-2"
                        >
                          <span className="font-medium text-slate-900">{entry.personNumber}</span>
                          <span>{entry.name}</span>
                          <span>{entry.function}</span>
                          <ActivityIcons activityType={entry.activityType} />
                          <span>{entry.date}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 rounded bg-slate-50 p-3 text-sm text-slate-600">
                    No wildcard entries found for this folder.
                  </p>
                )
              ) : (
                <p className="mt-3 rounded bg-slate-50 p-3 text-sm text-slate-600">
                  {selectedAll
                    ? 'Wildcards are shown for individual team folders.'
                    : 'Choose a folder to show wildcard attendance rows.'}
                </p>
              )}
            </CollapsiblePanel>

            {visibleRosterWarnings.length > 0 && (
              <div className="mt-4 rounded border border-amber-300 bg-amber-50 p-3" role="status">
                <h3 className="text-sm font-semibold text-amber-950">
                  Confirmed trainers missing from the team’s NDS roster
                </h3>
                <p className="mt-1 text-sm text-amber-900">
                  These trainers confirmed attendance in statistics but are absent from the team’s NDS roster.
                  Register them in the correct NDS course, refresh its trainer export, then generate again.
                  For shared teams, choose the appropriate subteam. Activity matching and conflicts still apply.
                </p>
                <div className="mt-3 divide-y divide-amber-200">
                  {visibleRosterWarnings.map((warning) => (
                    <details key={`${warning.sourceTeam}-${warning.personNumber}`} className="py-2">
                      <summary className="cursor-pointer text-sm font-medium text-amber-950">
                        {warning.sourceTeam} · {warning.trainerName} · {warning.activities.length} confirmed activities
                        <span className="ml-2 font-normal">NDS course: {warning.rosterTeams.join(' / ')}</span>
                      </summary>
                      <p className="mt-2 text-xs text-amber-900">Person number: {warning.personNumber}</p>
                      <ul className="mt-1 space-y-1 text-sm text-amber-950">
                        {warning.activities.map((activity) => (
                          <li key={`${activity.eventId}-${activity.date}-${activity.type}-${activity.name}`}>
                            {activity.date} · {activity.type} · {activity.name}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </div>
            )}

            {generateResult && hasMissingEntries && (
              <div className="mt-4 rounded border border-amber-300 bg-white p-4">
                <h2 className="text-lg font-semibold">Missing</h2>
                <div className="mt-3 space-y-4">
                  {generateResult.persons.missing.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold uppercase text-slate-500">
                        Missing persons: search in Bexio, and add AHV-Nr and date into team persons
                      </h3>
                      <div className="mt-2 divide-y divide-slate-200 rounded border border-slate-200 text-sm">
                        <div className="grid grid-cols-[70px_minmax(160px,1fr)_130px] items-center bg-slate-50 px-3 py-2 text-xs font-semibold uppercase text-slate-500">
                          <span>Team</span>
                          <span>Person</span>
                          <span>Date of birth</span>
                        </div>
                        {generateResult.persons.missing.map((person) => {
                          const [firstName = '', ...lastNameParts] = person.name.trim().split(/\s+/)
                          const lastName = lastNameParts.join(' ')
                          const firstNameKey = copyKey('first', person.sourceTeam, person.name, person.dateOfBirth)
                          const lastNameKey = copyKey('last', person.sourceTeam, person.name, person.dateOfBirth)

                          return (
                            <div
                              key={`${person.sourceTeam}-${person.name}-${person.dateOfBirth}`}
                              className="grid grid-cols-[70px_minmax(160px,1fr)_130px] items-center px-3 py-2"
                            >
                              <span className="font-medium text-slate-900">
                                {person.sourceTeam || '-'}
                              </span>
                              <span className="flex items-center gap-2 font-medium text-slate-900">
                                <button
                                  type="button"
                                  title="Remove from list"
                                  aria-label={`Remove ${person.name}`}
                                  onClick={() =>
                                    dismissMissingPerson(
                                      person.sourceTeam,
                                      person.name,
                                      person.dateOfBirth,
                                  )
                                }
                                className="inline-flex h-7 w-7 flex-none items-center justify-center rounded border border-slate-300 text-slate-600 hover:bg-slate-50"
                              >
                                <XMarkIcon className="h-4 w-4" />
                              </button>
                              <span>
                                <span className={copiedTexts[firstNameKey] ? 'font-bold' : undefined}>{firstName}</span>
                                {lastName && <> <span className={copiedTexts[lastNameKey] ? 'font-bold' : undefined}>{lastName}</span></>}
                              </span>
                              <CopyButton
                                label={`Copy first name ${firstName}`}
                                text="First"
                                disabled={!firstName}
                                onCopy={() => copyText(firstName, 'first name', firstNameKey)}
                              />
                              <CopyButton
                                label={lastName ? `Copy last name ${lastName}` : 'No last name available'}
                                text="Last"
                                disabled={!lastName}
                                onCopy={() => copyText(lastName, 'last name', lastNameKey)}
                              />
                            </span>
                            <span>{person.dateOfBirth}</span>
                          </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {generateResult.events.missing.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold uppercase text-slate-500">
                        Missing or wrong events: register the activity data in NDS
                      </h3>
                      <div className="mt-2 divide-y divide-slate-200 rounded border border-slate-200 text-sm">
                        <div className="grid grid-cols-[70px_minmax(120px,1fr)_150px] bg-slate-50 px-3 py-2 text-xs font-semibold uppercase text-slate-500">
                          <span>Team</span>
                          <span>Activity</span>
                          <span>Date</span>
                        </div>
                        {sortedMissingEvents.map((event) => (
                          <div
                            key={`${event.sourceTeam}-${event.type}-${event.date}`}
                            className="grid grid-cols-[70px_minmax(120px,1fr)_150px] px-3 py-2"
                          >
                            <span className="font-medium text-slate-900">
                              {event.sourceTeam || '-'}
                            </span>
                            <span className="flex items-center gap-2 font-medium text-slate-900">
                              <button
                                type="button"
                                title="Remove from list"
                                aria-label={`Remove ${event.type} ${event.date}`}
                                onClick={() =>
                                  dismissMissingEvent(event.sourceTeam, event.type, event.date)
                                }
                                className="inline-flex h-7 w-7 flex-none items-center justify-center rounded border border-slate-300 text-slate-600 hover:bg-slate-50"
                              >
                                <XMarkIcon className="h-4 w-4" />
                              </button>
                              {event.type}
                            </span>
                            <span className="flex items-center gap-2 whitespace-nowrap">
                              <span className={copiedTexts[copyKey('date', event.sourceTeam, event.type, event.date)] ? 'font-bold' : undefined}>
                                {event.date}
                              </span>
                              <CopyButton
                                label={`Copy date ${event.date} for ${event.sourceTeam} ${event.type}`}
                                onCopy={() => copyText(event.date, 'date', copyKey('date', event.sourceTeam, event.type, event.date))}
                              />
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(generateResult.trainers?.missing.length ?? 0) > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold uppercase text-slate-500">
                        Missing trainer for an event
                      </h3>
                      <div className="mt-2 divide-y divide-slate-200 rounded border border-slate-200 text-sm">
                        <div className="grid grid-cols-[70px_120px_130px_minmax(220px,1fr)] bg-slate-50 px-3 py-2 text-xs font-semibold uppercase text-slate-500">
                          <span>Team</span>
                          <span>Date</span>
                          <span>Activity</span>
                          <span>Available J+S trainers</span>
                        </div>
                        {generateResult.trainers.missing.map((trainer) => (
                          <div
                            key={`${trainer.sourceTeam}-${trainer.date}-${trainer.eventTypes}`}
                            className="grid grid-cols-[70px_120px_130px_minmax(220px,1fr)] px-3 py-2"
                          >
                            <span className="font-medium text-slate-900">
                              {trainer.sourceTeam || '-'}
                            </span>
                            <span>{trainer.date}</span>
                            <span className="font-medium text-slate-900">
                              {trainer.eventTypes}
                            </span>
                            <span>
                              {trainer.availableTrainers.length > 0
                                ? trainer.availableTrainers.join(', ')
                                : '-'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(generateResult.certifications?.missing.length ?? 0) > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold uppercase text-slate-500">
                        Missing certifications: open nds+certifications.xlsx and adapt
                      </h3>
                      <div className="mt-2 divide-y divide-slate-200 rounded border border-slate-200 text-sm">
                        <div className="grid grid-cols-[70px_150px_minmax(160px,1fr)] bg-slate-50 px-3 py-2 text-xs font-semibold uppercase text-slate-500">
                          <span>Team</span>
                          <span>Nr</span>
                          <span>Trainer</span>
                        </div>
                        {generateResult.certifications.missing.map((certification) => (
                          <div
                            key={`${certification.sourceTeam}-${certification.personNumber}`}
                            className="grid grid-cols-[70px_150px_minmax(160px,1fr)] px-3 py-2"
                          >
                            <span className="font-medium text-slate-900">
                              {certification.sourceTeam || '-'}
                            </span>
                            <span className="flex items-center gap-2 font-medium text-slate-900">
                              <button
                                type="button"
                                title="Remove from list"
                                aria-label={`Remove certification ${certification.personNumber}`}
                                onClick={() =>
                                  dismissMissingCertification(
                                    certification.sourceTeam,
                                    certification.personNumber,
                                  )
                                }
                                className="inline-flex h-7 w-7 flex-none items-center justify-center rounded border border-slate-300 text-slate-600 hover:bg-slate-50"
                              >
                                <XMarkIcon className="h-4 w-4" />
                              </button>
                              {certification.personNumber}
                            </span>
                            <span>{certification.trainerName || '-'}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {(generateResult || generateError) && (
              <div className="mt-4 rounded border border-slate-300 bg-white p-4">
                <h2 className="text-lg font-semibold">
                  {generateResult?.targetId === allTargetId
                    ? 'Overall Generate Output'
                    : 'Generate Output'}
                </h2>
                {generateError ? (
                  <pre className="mt-3 whitespace-pre-wrap rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                    {generateError}
                  </pre>
                ) : (
                  generateResult && (
                    <div className="mt-3 space-y-4">
                      <p className="text-sm text-slate-600">{generateResult.command}</p>
                      {generateResult.run.importFile && (
                        <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                          <span className="font-semibold">
                            {generateResult.run.importFile.records}
                          </span>{' '}
                          records written to {generateResult.run.importFile.file}
                        </div>
                      )}
                      {(generateResult.conflicts?.length ?? 0) > 0 && (
                        <div>
                          <h3 className="text-sm font-semibold uppercase text-slate-500">
                            Trainer conflicts
                          </h3>
                          <div className="mt-2 overflow-hidden rounded border border-amber-200 text-sm">
                            <div className="grid grid-cols-[80px_minmax(160px,1fr)_130px_130px_110px] bg-amber-50 px-3 py-2 text-xs font-semibold uppercase text-amber-900">
                              <span>Team</span>
                              <span>Trainer</span>
                              <span>Date, time</span>
                              <span>Conflicting team</span>
                              <span>Activity</span>
                            </div>
                            <div className="divide-y divide-amber-100">
                              {generateResult.conflicts.map((conflict, index) => {
                                const conflictingTeams = conflict.teams
                                  .map((team) => team.team)
                                  .filter((team) => team !== conflict.sourceTeam)
                                const fallbackTeams = conflict.teams.map((team) => team.team)
                                const activityTypes = Array.from(
                                  new Set(conflict.teams.map((team) => team.activityType)),
                                )

                                return (
                                  <div
                                    key={`${conflict.trainer}-${conflict.date}-${conflict.time}-${index}`}
                                    className="grid grid-cols-[80px_minmax(160px,1fr)_130px_130px_110px] px-3 py-2"
                                  >
                                    <span className="font-medium text-slate-900">
                                      {conflict.sourceTeam || '-'}
                                    </span>
                                    <span>
                                      {conflict.trainer}
                                      <span className="ml-1 text-xs text-slate-500">
                                        ({conflict.personNumber})
                                      </span>
                                    </span>
                                    <span>
                                      {conflict.date} {conflict.time}
                                    </span>
                                    <span className="font-medium text-slate-900">
                                      {(conflictingTeams.length > 0 ? conflictingTeams : fallbackTeams).join(', ')}
                                    </span>
                                    <span>{activityTypes.join(', ')}</span>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                      <div>
                        <h3 className="text-sm font-semibold uppercase text-slate-500">
                          Script output
                        </h3>
                        {getGenerateOutputs(generateResult).length > 0 ? (
                          <div className="mt-2 space-y-2">
                            {getGenerateOutputs(generateResult).map((output) => (
                              <div key={output.label}>
                                <p className="mb-1 text-xs font-semibold uppercase text-slate-500">
                                  {output.label}
                                </p>
                                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-slate-950 p-3 text-xs text-slate-100">
                                  {output.text}
                                </pre>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 rounded bg-slate-50 p-3 text-sm text-slate-600">
                            No script output.
                          </p>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </section>

          <aside className="rounded border border-slate-300 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold uppercase text-slate-500">Download Folder</h2>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoImportBestGuess}
                    onChange={(event) => {
                      autoImportEnabled.current = event.target.checked
                      setAutoImportBestGuess(event.target.checked)
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-red-700"
                  />
                  automatic import best guess
                </label>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {config?.downloadPatterns.join(' | ') ?? 'Waiting for patterns'}
              </p>
            </div>
            <div className="max-h-[calc(100vh-245px)] overflow-auto">
              {downloads.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">No matching files found.</div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {downloads.map((file) => (
                    <div key={file.name} className="p-4">
                      <div className="flex items-start gap-3">
                        <DocumentArrowDownIcon
                          className={`mt-0.5 h-5 w-5 flex-none ${
                            isExactDuplicate(file) ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`break-words text-sm font-semibold ${
                              isExactDuplicate(file)
                                ? 'text-slate-500 line-through'
                                : 'text-slate-950'
                            }`}
                          >
                            {file.name}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {formatBytes(file.size)} · {new Date(file.modifiedAt).toLocaleString()}
                          </p>
                          {file.guess && (
                            <p className="mt-2 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-900">
                              Guess {file.guess.name}: {file.guess.sameRowsPercent}% same rows (
                              {file.guess.matchingRows}/{file.guess.downloadedRows}), existing{' '}
                              {file.guess.existingRowsMatchedPercent}% matched
                            </p>
                          )}
                          {isActivityFile(file.name) && (
                            <p className="mt-2 text-xs text-slate-600">
                              Choose the team manually: activity dates can match across teams.
                            </p>
                          )}
                        </div>
                      </div>
                      {isExactDuplicate(file) ? (
                        <div className="mt-3 flex justify-end">
                          <button
                            type="button"
                            disabled={controlsLocked || isGenerating || movingFile === file.name}
                            onClick={() => void clearDownload(file)}
                            className="inline-flex h-9 items-center rounded border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:bg-slate-100 disabled:text-slate-400"
                          >
                            {movingFile === file.name ? 'Clearing' : 'Clear'}
                          </button>
                        </div>
                      ) : (
                        <div className="mt-3 grid grid-cols-[1fr_auto_auto] gap-2">
                          {shouldShowRowTarget(file) && (
                            <select
                              value={getMoveTargetId(file)}
                              aria-label={`Import folder for ${file.name}`}
                              disabled={controlsLocked}
                              onChange={(event) =>
                                setRowTargets((current) => ({
                                  ...current,
                                  [file.name]: event.target.value,
                                }))
                              }
                              className="h-9 rounded border border-slate-300 bg-white px-2 text-sm disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                            >
                              <option value="">Choose folder</option>
                              {targetOptions
                                .filter((target) => !isStatisticsFile(file.name) || target.level === 0)
                                .map((target) => (
                                  <option key={target.id} value={target.id}>
                                    {target.level > 0 ? `  ${target.name}` : target.name}
                                  </option>
                                ))}
                            </select>
                          )}
                          {(!isActivityFile(file.name) || getMoveTargetId(file)) && <button
                            type="button"
                            disabled={controlsLocked || isGenerating || movingFile === file.name}
                            onClick={() => void moveFile(file)}
                            className="col-start-2 inline-flex h-9 items-center rounded bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-wait disabled:bg-slate-400"
                          >
                            {movingFile === file.name
                              ? 'Importing'
                              : `Import${getMoveTargetId(file) ? ` to ${getMoveTargetId(file)}` : ''}`}
                          </button>}
                          <button
                            type="button"
                            disabled={controlsLocked || isGenerating || movingFile === file.name}
                            onClick={() => void clearDownload(file)}
                            className="col-start-3 inline-flex h-9 items-center rounded border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:bg-slate-100 disabled:text-slate-400"
                          >
                            {movingFile === file.name ? 'Clearing' : 'Clear'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </section>
      </main>
    </div>
  )
}

function CopyButton({
  label,
  text,
  disabled = false,
  onCopy,
}: {
  label: string
  text?: string
  disabled?: boolean
  onCopy: () => Promise<boolean>
}) {
  const [copyCount, setCopyCount] = useState(0)
  const copied = copyCount > 0

  useEffect(() => {
    if (!copyCount) return
    const timeout = window.setTimeout(() => setCopyCount(0), 1500)
    return () => window.clearTimeout(timeout)
  }, [copyCount])

  async function handleCopy() {
    if (await onCopy()) {
      setCopyCount((count) => count + 1)
    }
  }

  return (
    <button
      type="button"
      title={copied ? 'Copied' : label}
      aria-label={label}
      disabled={disabled}
      onClick={() => void handleCopy()}
      className="inline-grid h-7 flex-none items-center justify-items-center rounded border border-slate-300 px-1.5 text-xs text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className={`col-start-1 row-start-1 inline-flex items-center gap-1 ${copied ? 'invisible' : ''}`} aria-hidden="true">
        <ClipboardDocumentIcon className="h-4 w-4" />
        {text}
      </span>
      <span className={`col-start-1 row-start-1 text-emerald-700 ${copied ? '' : 'invisible'}`} aria-live="polite">
        Copied
      </span>
    </button>
  )
}

function FolderField({
  label,
  value,
  onPick,
  disabled = false,
}: {
  label: string
  value: string
  onPick: () => void
  disabled?: boolean
}) {
  return (
    <div>
      <span className="text-xs font-semibold uppercase text-slate-500">{label}</span>
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_40px] gap-2">
        <input
          readOnly
          value={value}
          className="h-10 min-w-0 rounded border border-slate-300 bg-slate-50 px-3 text-sm text-slate-700"
        />
        <IconButton label={`Pick ${label}`} onClick={onPick} disabled={disabled} />
      </div>
    </div>
  )
}

function IconButton({
  label,
  onClick,
  disabled = false,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 w-10 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
    >
      <FolderIcon className="h-5 w-5" />
    </button>
  )
}

function MetricPanel({
  label,
  value,
  description,
  detail,
}: {
  label: string
  value: number
  description: string
  detail?: string
}) {
  return (
    <div className="rounded border border-slate-300 bg-white p-4">
      <p className="text-sm font-semibold uppercase text-slate-500">{label}</p>
      <p className="mt-4 text-4xl font-semibold">{value}</p>
      <p className="mt-2 text-sm text-slate-600">{description}</p>
      {detail && <p className="mt-1 text-sm font-medium text-slate-800">{detail}</p>}
    </div>
  )
}

function CollapsiblePanel({
  title,
  storageKey,
  description,
  children,
}: {
  title: string
  storageKey: string
  description?: string
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === 'true'
    } catch {
      return false
    }
  })

  function toggle() {
    const next = !expanded
    setExpanded(next)
    try {
      localStorage.setItem(storageKey, String(next))
    } catch {
      // Keep the toggle usable when browser storage is unavailable.
    }
  }

  return (
    <section className="mb-4 rounded border border-slate-300 bg-white p-4">
      <h2>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          aria-controls={storageKey}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <span className="text-lg font-semibold">{title}</span>
          <span className="flex items-center gap-3">
            {description && <span className="text-xs font-medium text-slate-500">{description}</span>}
            <ChevronDownIcon className={`h-5 w-5 text-slate-600 ${expanded ? 'rotate-180' : ''}`} />
          </span>
        </button>
      </h2>
      <div id={storageKey} hidden={!expanded} className="mt-3">
        {children}
      </div>
    </section>
  )
}

function eventDateSortKey(date: string): string {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date)
  return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : date
}

function ActivityIcons({ activityType }: { activityType: string }) {
  const hasTraining = /Training/i.test(activityType)
  const hasMatch = /Wettkampf/i.test(activityType)

  return (
    <span className="flex items-center gap-1.5" aria-label={activityType}>
      {hasTraining && (
        <span
          title="Training"
          className="inline-flex h-7 w-7 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700"
        >
          <AcademicCapIcon className="h-4 w-4" />
        </span>
      )}
      {hasMatch && (
        <span
          title="Wettkampf"
          className="inline-flex h-7 w-7 items-center justify-center rounded border border-sky-200 bg-sky-50 text-sky-700"
        >
          <TrophyIcon className="h-4 w-4" />
        </span>
      )}
      {!hasTraining && !hasMatch && <span>{activityType}</span>}
    </span>
  )
}

function formatBytes(value: number) {
  if (value < 1024) {
    return `${value} B`
  }

  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`
  }

  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

function sumTeamCounts(targets: TeamStatus[]) {
  return targets.reduce(
    (total, target) => ({
      players: total.players + target.counts.players,
      trainers: total.trainers + target.counts.trainers,
      assistants: total.assistants + target.counts.assistants,
      trainings: total.trainings + target.counts.trainings,
      tournaments: total.tournaments + target.counts.tournaments,
      summary: total.summary + target.counts.summary,
      files: total.files + target.counts.files,
    }),
    {
      players: 0,
      trainers: 0,
      assistants: 0,
      trainings: 0,
      tournaments: 0,
      summary: 0,
      files: 0,
    },
  )
}

function isActivityFile(filename: string) {
  return /_(?:aktivitäten|aktivitaeten)_.*\.xlsx$/i.test(filename.normalize('NFC'))
}

function isStatisticsFile(filename: string) {
  return /^statistics-.*\.csv$/i.test(filename)
}

function getGenerateKey(season: string, targetId: string) {
  return `${season}/${targetId}`
}

function getGenerateOutputs(result: GenerateResult) {
  return [
    { label: 'Run', text: result.run.output },
    { label: 'Persons', text: result.persons.output },
    { label: 'Events', text: result.events.output },
  ].filter((output) => output.text.trim().length > 0)
}

export default App
