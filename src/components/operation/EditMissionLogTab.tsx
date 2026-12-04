
'use client'

import { localizeText } from '@/lib/api-error-message';
import axios from 'axios'

import { FlightLogsTab } from '@/components/operation/FlightLogsTab'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { FlytbaseOrganization } from './MissionCompleteModal'

interface FlightLog {
    log_id: number
    log_source: 'manual' | 'flytbase'
    original_filename: string
    flytbase_flight_id: string | null
    uploaded_at: string
    download_url: string
}

interface FlytbaseFlight {
    flight_id: string
    flight_name?: string
    start_time?: number
    end_time?: number
    duration?: number
    distance?: number
    drone_name?: string
    status?: string
}

export function EditMissionLogTab({ missionId, isDark }: { missionId: number; isDark: boolean }) {
    const [logs, setLogs] = useState<FlightLog[]>([])
    const [loadingLogs, setLoadingLogs] = useState(false)
    const [uploading, setUploading] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [fbWindow, setFbWindow] = useState(30)
    const [loadingFlights, setLoadingFlights] = useState(false)
    const [flights, setFlights] = useState<FlytbaseFlight[]>([])
    const [selectedFlight, setSelectedFlight] = useState<string | null>(null)
    const [attachingFlight, setAttachingFlight] = useState(false)
    const [autoSyncingFlight, setAutoSyncingFlight] = useState(false)
    const [flightsError, setFlightsError] = useState<string | null>(null)
    const [organizations, setOrganizations] = useState<FlytbaseOrganization[]>([])
    const [selectedOrganization, setSelectedOrganization] = useState<FlytbaseOrganization | null>(null)
    const [orgLoading, setOrgLoading] = useState(false)
    // false: only the orgs linked to the mission's client; true: every org assigned to the user
    const [showAllOrgs, setShowAllOrgs] = useState(false)
    // Bumped on every organizations request so a slower, older response can't overwrite a newer one
    const orgRequestRef = useRef(0)
    const selectedOrgIdRef = useRef<number | null>(null)
    useEffect(() => {
        selectedOrgIdRef.current = selectedOrganization?.organization_id ?? null
    }, [selectedOrganization])

    useEffect(() => {
        setLoadingLogs(true)
        axios.get(`/api/operation/board/flight-logs?mission_id=${missionId}`)
            .then(res => { if (res.data.code === 1) setLogs(res.data.data ?? []) })
            .catch(() => toast.error(localizeText('Failed to load flight logs')))
            .finally(() => setLoadingLogs(false))
    }, [missionId])

    /**
     * Load the organization list.
     * all=false: orgs assigned to the user and linked to the mission's client.
     * all=true:  every org assigned to the user.
     * keepSelection: keep the current org if it is still listed (used when toggling).
     */
    const loadOrganizations = useCallback(async (all: boolean, keepSelection: boolean) => {
        const requestId = ++orgRequestRef.current
        setOrgLoading(true)
        try {
            const url = all
                ? '/api/flytbase/my-organizations'
                : `/api/flytbase/my-organizations?missionId=${missionId}`
            const res = await axios.get(url)
            if (requestId !== orgRequestRef.current) return
            if (!res.data.success) throw new Error('Failed to load organizations')
            const orgs: FlytbaseOrganization[] = res.data.organizations ?? []
            const currentId = keepSelection ? selectedOrgIdRef.current : null
            const kept = currentId != null ? orgs.find(o => o.organization_id === currentId) : undefined
            // Otherwise preselect the org linked to the mission's client; the user can still change it.
            const linked = orgs.find(o => o.organization_id === res.data.default_organization_id)
            const next = kept ?? linked ?? (orgs.length === 1 ? orgs[0] : null)
            setOrganizations(orgs)
            setShowAllOrgs(all)
            setSelectedOrganization(next)
            // Flights listed so far belong to the previous org: drop them if the org changed.
            if ((next?.organization_id ?? null) !== selectedOrgIdRef.current) {
                setFlights([])
                setSelectedFlight(null)
                setFlightsError(null)
            }
        } catch {
            if (requestId !== orgRequestRef.current) return
            toast.error(localizeText('Failed to load organizations'))
        } finally {
            if (requestId === orgRequestRef.current) setOrgLoading(false)
        }
    }, [missionId])

    useEffect(() => {
        // A new mission starts from the client-scoped list with nothing carried over.
        setShowAllOrgs(false)
        setOrganizations([])
        setSelectedOrganization(null)
        loadOrganizations(false, false)
    }, [loadOrganizations])

    const handleToggleShowAllOrgs = () => {
        loadOrganizations(!showAllOrgs, true)
    }

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return
        setUploading(true)
        try {
            const form = new FormData()
            form.append('mission_id', String(missionId))
            form.append('file', file)
            const { data } = await axios.post('/api/operation/board/flight-logs/upload', form)
            if (data.code === 1) {
                toast.success(localizeText('Log file uploaded'))
                const res = await axios.get(`/api/operation/board/flight-logs?mission_id=${missionId}`)
                if (res.data.code === 1) setLogs(res.data.data ?? [])
            } else {
                toast.error(data.message ?? localizeText('Upload failed'))
            }
        } catch (err: any) {
            toast.error(err.response?.data?.message ?? localizeText('Upload failed'))
        } finally {
            setUploading(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const handleFetchFlights = async () => {
        if (!selectedOrganization) {
            setFlightsError(localizeText('Select a FlytBase organization first.'))
            return
        }
        setLoadingFlights(true)
        setFlights([])
        setSelectedFlight(null)
        setFlightsError(null)
        try {
            const { data } = await axios.get(
                `/api/flytbase/flights?window=${fbWindow}&organizationId=${selectedOrganization.organization_id}`
            )
            if (data.success) {
                setFlights(data.flights ?? [])
                if ((data.flights ?? []).length === 0) setFlightsError('No flights found in this time window.')
            } else {
                setFlightsError(data.error ?? 'Failed to fetch flights')
            }
        } catch {
            setFlightsError('Failed to fetch Control Center flights')
        } finally {
            setLoadingFlights(false)
        }
    }

    const handleAttachFlight = async () => {
        if (!selectedFlight) return
        if (!selectedOrganization) {
            setFlightsError(localizeText('Select a FlytBase organization first.'))
            return
        }
        setAttachingFlight(true)
        setFlightsError(null)
        try {
            const { data } = await axios.post('/api/operation/board/flight-logs/flytbase', {
                mission_id: missionId,
                flight_id: selectedFlight,
                organization_id: selectedOrganization.organization_id,
            })
            if (data.code === 1) {
                toast.success(localizeText('Flight attached — mission start/end time and post-flight data synced'))
                setSelectedFlight(null)
                setFlights([])
                const res = await axios.get(`/api/operation/board/flight-logs?mission_id=${missionId}`)
                if (res.data.code === 1) setLogs(res.data.data ?? [])
            } else {
                toast.error(data.message ?? localizeText('Attach failed'))
            }
        } catch (err: any) {
            toast.error(err.response?.data?.message ?? localizeText('Failed to attach flight'))
        } finally {
            setAttachingFlight(false)
            setAutoSyncingFlight(false)
        }
    }

    const handleOrganizationChange = (organizationId: number) => {
        const org = organizations.find(o => o.organization_id === organizationId)
        setSelectedOrganization(org ?? null)
        setFlights([])
        setSelectedFlight(null)
        setFlightsError(null)
    }

    return (
        <FlightLogsTab
            logs={logs}
            loadingLogs={loadingLogs}
            uploading={uploading}
            fileInputRef={fileInputRef}
            fbWindow={fbWindow}
            loadingFlights={loadingFlights}
            flights={flights}
            selectedFlight={selectedFlight}
            attachingFlight={attachingFlight}
            autoSyncingFlight={autoSyncingFlight}
            flightsError={flightsError}
            isDark={isDark}
            organizations={organizations}
            selectedOrganization={selectedOrganization}
            orgLoading={orgLoading}
            showAllOrgs={showAllOrgs}
            onToggleShowAllOrgs={handleToggleShowAllOrgs}
            onOrganizationChange={handleOrganizationChange}
            onFileChange={handleFileChange}
            onWindowChange={setFbWindow}
            onFetchFlights={handleFetchFlights}
            onSelectFlight={id => setSelectedFlight(prev => prev === id ? null : id)}
            onAttachFlight={handleAttachFlight}
        />
    )
}
