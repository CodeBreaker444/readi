
'use client'

import { localizeText } from '@/lib/api-error-message';
import axios from 'axios'

import { FlightLogsTab } from '@/components/operation/FlightLogsTab'
import { useEffect, useRef, useState } from 'react'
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

    useEffect(() => {
        setLoadingLogs(true)
        axios.get(`/api/operation/board/flight-logs?mission_id=${missionId}`)
            .then(res => { if (res.data.code === 1) setLogs(res.data.data ?? []) })
            .catch(() => toast.error(localizeText('Failed to load flight logs')))
            .finally(() => setLoadingLogs(false))
    }, [missionId])

    useEffect(() => {
        setOrgLoading(true)
        axios.get(`/api/flytbase/my-organizations?missionId=${missionId}`)
            .then(res => {
                if (res.data.success) {
                    const orgs: FlytbaseOrganization[] = res.data.organizations ?? []
                    setOrganizations(orgs)
                    // Preselect the org linked to the mission's client; the user can still change it.
                    const linked = orgs.find(o => o.organization_id === res.data.default_organization_id)
                    setSelectedOrganization(linked ?? (orgs.length === 1 ? orgs[0] : null))
                }
            })
            .catch(() => toast.error(localizeText('Failed to load organizations')))
            .finally(() => setOrgLoading(false))
    }, [missionId])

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
            onOrganizationChange={handleOrganizationChange}
            onFileChange={handleFileChange}
            onWindowChange={setFbWindow}
            onFetchFlights={handleFetchFlights}
            onSelectFlight={id => setSelectedFlight(prev => prev === id ? null : id)}
            onAttachFlight={handleAttachFlight}
        />
    )
}
