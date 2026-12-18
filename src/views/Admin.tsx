'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Link,
  MenuItem,
  Paper,
  Snackbar,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import api from '../lib/api';
import { CATEGORY_META, GAME_TYPES, getGameTypeName, registerCustomGames, type CategoryId } from '../constants/games';
import { createFieldPin } from '../components/mapPins';

type AdminField = {
  _id: string;
  name: string;
  sports?: string[];
  lat?: number;
  lng?: number;
  price?: number;
  address?: string;
  description?: string;
  contactPhone?: string;
  contactEmail?: string;
  contactLabel?: string;
  source?: string;
  sourceUrl?: string;
  adminNotes?: string;
  dataStatus?: string;
  listingOnly?: boolean;
  published?: boolean;
  courtOwner?: { _id: string; name: string; email: string } | string | null;
};

type Stats = {
  users: { total: number; players: number; courts: number; unverified: number };
  fields: { total: number; published: number; hidden: number; listing: number; partner: number };
  matches: {
    total: number; open: number; full: number; completed: number; failed: number;
    cancelled: number; pendingCourtApproval: number;
  };
  games?: { pending: number };
};

type AdminUserRow = {
  _id: string; name: string; email: string; role: string; provider: string;
  emailVerified?: boolean; createdAt?: string; ratingAvg?: number; ratingsCount?: number;
  reliabilityScore?: number; level?: number;
};

type AdminMatchRow = {
  _id: string; sport: string; dateTime: string; status: string; courtApproval?: string;
  isInformal?: boolean; informalLocation?: { name?: string };
  fieldId?: { name?: string; listingOnly?: boolean } | null;
  createdBy?: { name?: string; email?: string } | null;
  playersCount: number; minPlayers?: number; maxPlayers?: number;
};

const GRACANICA: [number, number] = [42.5995, 21.1925];

const errMsg = (e: any, fallback = 'Greška') => e?.response?.data?.message || fallback;
const fmtDate = (s?: string) =>
  s ? new Date(s).toLocaleString('sr-RS', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

const buildSportOptions = () => Object.values(GAME_TYPES)
  .map((g) => ({ id: g.id, label: g.name, group: CATEGORY_META[g.category]?.label || g.category }))
  .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));

function hasCoords(f: Pick<AdminField, 'lat' | 'lng'>) {
  return typeof f.lat === 'number' && typeof f.lng === 'number';
}

// ---------------------------------------------------------------- map picker
function ClickToPlace({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
function FixSize({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    // The map lives inside a dialog: recompute its size once it is visible.
    const t = window.setTimeout(() => { map.invalidateSize(); map.setView(center); }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
function LocationPicker({ lat, lng, onChange }: { lat?: number; lng?: number; onChange: (lat: number, lng: number) => void }) {
  const center: [number, number] = typeof lat === 'number' && typeof lng === 'number' ? [lat, lng] : GRACANICA;
  return (
    <Box sx={{ height: 300, borderRadius: 2, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
      <MapContainer center={center} zoom={typeof lat === 'number' ? 16 : 12} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FixSize center={center} />
        <ClickToPlace onPick={onChange} />
        {typeof lat === 'number' && typeof lng === 'number' && (
          <Marker
            position={[lat, lng]}
            icon={createFieldPin()}
            draggable
            eventHandlers={{
              dragend: (e) => {
                const p = (e.target as L.Marker).getLatLng();
                onChange(p.lat, p.lng);
              },
            }}
          />
        )}
      </MapContainer>
    </Box>
  );
}

// ---------------------------------------------------------------- venue dialog
type FormState = {
  name: string; address: string; description: string; sports: string[];
  lat: string; lng: string; price: string;
  contactLabel: string; contactPhone: string; contactEmail: string;
  source: string; sourceUrl: string; dataStatus: string; adminNotes: string;
  published: boolean; listingOnly: boolean;
};

function toForm(f: AdminField | null): FormState {
  return {
    name: f?.name || '',
    address: f?.address || '',
    description: f?.description || '',
    sports: f?.sports || [],
    lat: typeof f?.lat === 'number' ? String(f.lat) : '',
    lng: typeof f?.lng === 'number' ? String(f.lng) : '',
    price: typeof f?.price === 'number' ? String(f.price) : '',
    contactLabel: f?.contactLabel || '',
    contactPhone: f?.contactPhone || '',
    contactEmail: f?.contactEmail || '',
    source: f?.source || '',
    sourceUrl: f?.sourceUrl || '',
    dataStatus: f?.dataStatus || '',
    adminNotes: f?.adminNotes || '',
    published: f ? f.published !== false : false,
    listingOnly: f ? Boolean(f.listingOnly) : true,
  };
}

function FieldDialog({
  field, open, onClose, onSaved, onDeleted,
}: {
  field: AdminField | null; // null = new venue
  open: boolean;
  onClose: () => void;
  onSaved: (f: AdminField) => void;
  onDeleted: (id: string) => void;
}) {
  const [form, setForm] = useState<FormState>(toForm(field));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setForm(toForm(field)); setError(null); }
  }, [open, field]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((p) => ({ ...p, [k]: v }));
  const sportOptions = buildSportOptions();
  const owned = Boolean(field?.courtOwner);
  const lat = form.lat.trim() === '' ? undefined : Number(form.lat);
  const lng = form.lng.trim() === '' ? undefined : Number(form.lng);

  const save = async () => {
    setSaving(true);
    setError(null);
    const payload: Record<string, unknown> = {
      name: form.name,
      address: form.address,
      description: form.description,
      sports: form.sports,
      lat: form.lat.trim() === '' ? null : form.lat,
      lng: form.lng.trim() === '' ? null : form.lng,
      price: form.price.trim() === '' ? null : form.price,
      contactLabel: form.contactLabel,
      contactPhone: form.contactPhone,
      contactEmail: form.contactEmail,
      source: form.source,
      sourceUrl: form.sourceUrl,
      dataStatus: form.dataStatus,
      adminNotes: form.adminNotes,
      published: form.published,
    };
    if (!owned) payload.listingOnly = form.listingOnly;
    try {
      const res = field
        ? await api.put<AdminField>(`/api/admin/fields/${field._id}`, payload)
        : await api.post<AdminField>('/api/admin/fields', payload);
      onSaved(res.data);
      onClose();
    } catch (e) {
      setError(errMsg(e, 'Čuvanje nije uspelo'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!field) return;
    if (!window.confirm(`Obrisati „${field.name}“?${owned ? ' Mesto ima vlasnika (partnera).' : ''} Ovo se ne može poništiti.`)) return;
    try {
      await api.delete(`/api/admin/fields/${field._id}`);
      onDeleted(field._id);
      onClose();
    } catch (e) {
      setError(errMsg(e, 'Brisanje nije uspelo'));
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="lg" fullWidth>
      <DialogTitle>{field ? `Uredi: ${field.name}` : 'Novo mesto'}</DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {owned && (
          <Alert severity="info" sx={{ mb: 2 }}>
            Ovo mesto ima vlasnika (partner). Možeš menjati prikaz i podatke, ali vlasništvo se ne menja ovde.
          </Alert>
        )}
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
          <Stack spacing={2}>
            <Typography variant="subtitle2" color="text.secondary">Šta vide igrači</Typography>
            <TextField label="Naziv" value={form.name} onChange={(e) => set('name', e.target.value)} required fullWidth />
            <TextField label="Adresa / mesto" value={form.address} onChange={(e) => set('address', e.target.value)} fullWidth />
            <TextField
              label="Opis (šta nude)" value={form.description} onChange={(e) => set('description', e.target.value)}
              multiline minRows={2} fullWidth helperText="Prikazuje se u napomeni za igrače."
            />
            <Autocomplete
              multiple
              options={sportOptions}
              groupBy={(o) => o.group}
              getOptionLabel={(o) => o.label}
              value={sportOptions.filter((o) => form.sports.includes(o.id))}
              onChange={(_, v) => set('sports', v.map((o) => o.id))}
              renderInput={(p) => <TextField {...p} label="Igre / sportovi" />}
            />
            <TextField label="Cena (EUR)" value={form.price} onChange={(e) => set('price', e.target.value)} type="number" fullWidth />
            <Typography variant="subtitle2" color="text.secondary" sx={{ pt: 1 }}>Kontakt za rezervaciju</Typography>
            <TextField label="Ime kontakta (npr. Opština Gračanica)" value={form.contactLabel} onChange={(e) => set('contactLabel', e.target.value)} fullWidth />
            <Stack direction="row" spacing={2}>
              <TextField label="Telefon" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} fullWidth />
              <TextField label="E-mail" value={form.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} fullWidth />
            </Stack>
          </Stack>

          <Stack spacing={2}>
            <Typography variant="subtitle2" color="text.secondary">Lokacija (klikni na mapu ili prevuci pin)</Typography>
            <LocationPicker
              lat={lat} lng={lng}
              onChange={(la, ln) => { set('lat', la.toFixed(6)); set('lng', ln.toFixed(6)); }}
            />
            <Stack direction="row" spacing={2} alignItems="center">
              <TextField label="Latitude" value={form.lat} onChange={(e) => set('lat', e.target.value)} fullWidth size="small" />
              <TextField label="Longitude" value={form.lng} onChange={(e) => set('lng', e.target.value)} fullWidth size="small" />
              {lat !== undefined && lng !== undefined && (
                <Link href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noopener noreferrer" sx={{ whiteSpace: 'nowrap' }}>
                  Google Maps
                </Link>
              )}
            </Stack>
            <Typography variant="subtitle2" color="text.secondary" sx={{ pt: 1 }}>Interno (igrači ovo ne vide)</Typography>
            <Stack direction="row" spacing={2}>
              <TextField label="Izvor podataka" value={form.source} onChange={(e) => set('source', e.target.value)} fullWidth size="small" />
              <TextField label="Link izvora" value={form.sourceUrl} onChange={(e) => set('sourceUrl', e.target.value)} fullWidth size="small" />
            </Stack>
            <TextField label="Status podataka" value={form.dataStatus} onChange={(e) => set('dataStatus', e.target.value)} multiline minRows={2} fullWidth size="small" />
            <TextField label="Beleške" value={form.adminNotes} onChange={(e) => set('adminNotes', e.target.value)} multiline minRows={3} fullWidth size="small" />
          </Stack>
        </Box>
        <Stack direction="row" spacing={4} sx={{ mt: 2 }} alignItems="center">
          <FormControlLabel
            control={<Switch checked={form.published} onChange={(e) => set('published', e.target.checked)} />}
            label={form.published ? 'Prikazuje se na mapi' : 'Sakriveno (čeka odobrenje)'}
          />
          {!owned && (
            <FormControlLabel
              control={<Switch checked={form.listingOnly} onChange={(e) => set('listingOnly', e.target.checked)} />}
              label="Samo prikaz (rezervacije van Plejka)"
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, justifyContent: 'space-between' }}>
        <Box>
          {field && (
            <Button color="error" onClick={remove} disabled={saving}>Obriši</Button>
          )}
        </Box>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose} disabled={saving}>Otkaži</Button>
          <Button variant="contained" onClick={save} disabled={saving || !form.name.trim()}>
            {saving ? 'Čuvanje…' : 'Sačuvaj'}
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------- tabs
const FIELD_FILTERS = [
  { v: '', label: 'Sva mesta' },
  { v: 'hidden', label: 'Čekaju odobrenje' },
  { v: 'published', label: 'Prikazana na mapi' },
  { v: 'listing', label: 'Samo prikaz' },
  { v: 'partner', label: 'Partneri' },
];

function VenuesTab({ notify }: { notify: (m: string, sev?: 'success' | 'error') => void }) {
  const [fields, setFields] = useState<AdminField[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AdminField | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<AdminField[]>('/api/admin/fields', { params: { status: status || undefined, search: search || undefined } });
      setFields(res.data);
    } catch (e) {
      notify(errMsg(e, 'Učitavanje mesta nije uspelo'), 'error');
    } finally {
      setLoading(false);
    }
  }, [status, search, notify]);

  useEffect(() => {
    const t = window.setTimeout(load, search ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [load, search]);

  const togglePublish = async (f: AdminField) => {
    const next = f.published === false;
    try {
      const res = await api.put<AdminField>(`/api/admin/fields/${f._id}`, { published: next });
      setFields((prev) => prev.map((x) => (x._id === f._id ? res.data : x)));
      notify(next ? `„${f.name}“ je sada vidljivo na mapi` : `„${f.name}“ je sakriveno`, 'success');
    } catch (e) {
      notify(errMsg(e, 'Promena nije uspela'), 'error');
    }
  };

  const changeMode = async (f: AdminField, listingOnly: boolean) => {
    const detachOwner = Boolean(f.courtOwner);
    if (detachOwner) {
      const owner = typeof f.courtOwner === 'object' && f.courtOwner ? f.courtOwner.name : 'vlasnik';
      if (!window.confirm(`„${f.name}“ više neće biti partner: vlasnik (${owner}) gubi pristup ovom mestu, a mečevi koji čekaju njegovo odobrenje biće automatski odobreni. Nastaviti?`)) return;
    }
    try {
      const res = await api.put<AdminField>(`/api/admin/fields/${f._id}`, detachOwner ? { listingOnly, detachOwner: true } : { listingOnly });
      setFields((prev) => prev.map((x) => (x._id === f._id ? res.data : x)));
      notify(`„${f.name}“: ${listingOnly ? 'samo prikaz' : 'rezervacije preko Plejka'}`, 'success');
    } catch (e) {
      notify(errMsg(e, 'Promena nije uspela'), 'error');
    }
  };

  const removeField = async (f: AdminField) => {
    const owner = f.courtOwner && typeof f.courtOwner === 'object' ? f.courtOwner.name : '';
    if (!window.confirm(`Obrisati „${f.name}“?${f.courtOwner ? ` Mesto ima vlasnika${owner ? ` (${owner})` : ''}.` : ''} Ovo se ne može poništiti.`)) return;
    try {
      await api.delete(`/api/admin/fields/${f._id}`);
      setFields((prev) => prev.filter((x) => x._id !== f._id));
      notify(`„${f.name}“ je obrisano`, 'success');
    } catch (e) {
      notify(errMsg(e, 'Brisanje nije uspelo'), 'error');
    }
  };

  const openEdit = (f: AdminField | null) => { setEditing(f); setDialogOpen(true); };

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} alignItems="center">
        <TextField select size="small" label="Prikaz" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 220 }}>
          {FIELD_FILTERS.map((o) => <MenuItem key={o.v} value={o.v}>{o.label}</MenuItem>)}
        </TextField>
        <TextField size="small" label="Pretraga (naziv, adresa, telefon)" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 320 }} />
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" onClick={() => openEdit(null)}>Dodaj mesto</Button>
      </Stack>

      <Paper variant="outlined">
        {loading ? (
          <Box p={4} display="flex" justifyContent="center"><CircularProgress /></Box>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Naziv</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Igre</TableCell>
                <TableCell>Kontakt</TableCell>
                <TableCell>Provera podataka</TableCell>
                <TableCell align="center">Na mapi</TableCell>
                <TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {fields.map((f) => {
                const visible = f.published !== false;
                const missing: string[] = [];
                if (!hasCoords(f)) missing.push('lokacija');
                if (!f.sports || f.sports.length === 0) missing.push('igre');
                return (
                  <TableRow key={f._id} hover sx={{ opacity: visible ? 1 : 0.85 }}>
                    <TableCell sx={{ maxWidth: 260 }}>
                      <Typography variant="body2" fontWeight={600}>{f.name}</Typography>
                      <Typography variant="caption" color="text.secondary">{f.address || '—'}</Typography>
                    </TableCell>
                    <TableCell>
                      <Stack spacing={0.5} alignItems="flex-start">
                        <TextField
                          select
                          size="small"
                          value={f.courtOwner ? 'partner' : f.listingOnly ? 'listing' : 'plejko'}
                          onChange={(e) => { if (e.target.value !== 'partner') changeMode(f, e.target.value === 'listing'); }}
                          sx={{ minWidth: 210, '& .MuiSelect-select': { py: 0.5, fontSize: 13 } }}
                        >
                          <MenuItem value="partner" disabled>Partner (ima vlasnika)</MenuItem>
                          <MenuItem value="listing">Samo prikaz (kontakt van Plejka)</MenuItem>
                          <MenuItem value="plejko">Rezervacije preko Plejka</MenuItem>
                        </TextField>
                        {missing.length > 0 && <Chip size="small" color="error" variant="outlined" label={`Nedostaje: ${missing.join(', ')}`} />}
                      </Stack>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 220 }}>
                      <Typography variant="caption">{(f.sports || []).map(getGameTypeName).join(', ') || '—'}</Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 200 }}>
                      <Typography variant="caption" display="block">{f.contactPhone || '—'}</Typography>
                      {f.contactEmail && <Typography variant="caption" color="text.secondary">{f.contactEmail}</Typography>}
                    </TableCell>
                    <TableCell sx={{ maxWidth: 260 }}>
                      <Tooltip title={f.adminNotes || ''}>
                        <Typography variant="caption" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {f.dataStatus || '—'}
                        </Typography>
                      </Tooltip>
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title={visible ? 'Sakrij sa mape' : 'Prikaži na mapi'}>
                        <Switch checked={visible} onChange={() => togglePublish(f)} />
                      </Tooltip>
                    </TableCell>
                    <TableCell align="right">
                      <Button size="small" onClick={() => openEdit(f)}>Uredi</Button>
                      <Button size="small" color="error" onClick={() => removeField(f)}>Obriši</Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {fields.length === 0 && (
                <TableRow><TableCell colSpan={7} align="center"><Typography color="text.secondary" py={3}>Nema mesta.</Typography></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>

      <FieldDialog
        field={editing}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSaved={(f) => {
          setFields((prev) => (prev.some((x) => x._id === f._id) ? prev.map((x) => (x._id === f._id ? f : x)) : [f, ...prev]));
          notify('Sačuvano', 'success');
        }}
        onDeleted={(id) => { setFields((prev) => prev.filter((x) => x._id !== id)); notify('Obrisano', 'success'); }}
      />
    </Stack>
  );
}

function UsersTab({ notify }: { notify: (m: string, sev?: 'success' | 'error') => void }) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');

  useEffect(() => {
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get<AdminUserRow[]>('/api/admin/users', { params: { search: search || undefined, role: role || undefined } });
        setUsers(res.data);
      } catch (e) {
        notify(errMsg(e, 'Učitavanje korisnika nije uspelo'), 'error');
      } finally {
        setLoading(false);
      }
    }, search ? 300 : 0);
    return () => window.clearTimeout(t);
  }, [search, role, notify]);

  const verify = async (u: AdminUserRow) => {
    try {
      await api.post(`/api/admin/users/${u._id}/verify-email`);
      setUsers((prev) => prev.map((x) => (x._id === u._id ? { ...x, emailVerified: true } : x)));
      notify(`E-mail potvrđen: ${u.email}`, 'success');
    } catch (e) {
      notify(errMsg(e), 'error');
    }
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2}>
        <TextField size="small" label="Pretraga (ime, e-mail)" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 320 }} />
        <TextField select size="small" label="Uloga" value={role} onChange={(e) => setRole(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="">Sve</MenuItem>
          <MenuItem value="player">Igrači</MenuItem>
          <MenuItem value="court">Tereni</MenuItem>
        </TextField>
      </Stack>
      <Paper variant="outlined">
        {loading ? (
          <Box p={4} display="flex" justifyContent="center"><CircularProgress /></Box>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Ime</TableCell><TableCell>E-mail</TableCell><TableCell>Uloga</TableCell>
                <TableCell>Prijava</TableCell><TableCell>Ocena</TableCell><TableCell>Pouzdanost</TableCell>
                <TableCell>Registrovan</TableCell><TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {users.map((u) => {
                const verified = u.emailVerified || (u.provider && u.provider !== 'local');
                return (
                  <TableRow key={u._id} hover>
                    <TableCell>{u.name}</TableCell>
                    <TableCell>
                      {u.email} {!verified && <Chip size="small" color="warning" label="nepotvrđen" sx={{ ml: 1 }} />}
                    </TableCell>
                    <TableCell><Chip size="small" label={u.role === 'court' ? 'Teren' : 'Igrač'} /></TableCell>
                    <TableCell>{u.provider}</TableCell>
                    <TableCell>{u.ratingsCount ? `${(u.ratingAvg ?? 0).toFixed(1)} (${u.ratingsCount})` : '—'}</TableCell>
                    <TableCell>{u.reliabilityScore ?? '—'}</TableCell>
                    <TableCell>{fmtDate(u.createdAt)}</TableCell>
                    <TableCell align="right">
                      {!verified && <Button size="small" onClick={() => verify(u)}>Potvrdi e-mail</Button>}
                    </TableCell>
                  </TableRow>
                );
              })}
              {users.length === 0 && (
                <TableRow><TableCell colSpan={8} align="center"><Typography color="text.secondary" py={3}>Nema korisnika.</Typography></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  );
}

const MATCH_STATUS: Record<string, { label: string; color: 'default' | 'success' | 'warning' | 'error' | 'info' }> = {
  open: { label: 'Otvoren', color: 'info' },
  full: { label: 'Popunjen', color: 'success' },
  completed: { label: 'Završen', color: 'default' },
  failed: { label: 'Nije uspeo', color: 'warning' },
  otkazano: { label: 'Otkazan', color: 'error' },
};

function MatchesTab({ notify }: { notify: (m: string, sev?: 'success' | 'error') => void }) {
  const [matches, setMatches] = useState<AdminMatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<AdminMatchRow[]>('/api/admin/matches', { params: { status: status || undefined } });
      setMatches(res.data);
    } catch (e) {
      notify(errMsg(e, 'Učitavanje mečeva nije uspelo'), 'error');
    } finally {
      setLoading(false);
    }
  }, [status, notify]);
  useEffect(() => { load(); }, [load]);

  const cancel = async (m: AdminMatchRow) => {
    if (!window.confirm('Otkazati ovaj meč? Igrači će videti da je otkazan.')) return;
    try {
      await api.post(`/api/admin/matches/${m._id}/cancel`);
      notify('Meč je otkazan', 'success');
      load();
    } catch (e) {
      notify(errMsg(e), 'error');
    }
  };

  return (
    <Stack spacing={2}>
      <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 200, maxWidth: 200 }}>
        <MenuItem value="">Svi</MenuItem>
        {Object.entries(MATCH_STATUS).map(([k, v]) => <MenuItem key={k} value={k}>{v.label}</MenuItem>)}
      </TextField>
      <Paper variant="outlined">
        {loading ? (
          <Box p={4} display="flex" justifyContent="center"><CircularProgress /></Box>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Termin</TableCell><TableCell>Igra</TableCell><TableCell>Mesto</TableCell>
                <TableCell>Organizator</TableCell><TableCell>Igrači</TableCell><TableCell>Status</TableCell>
                <TableCell>Teren odobrio</TableCell><TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {matches.map((m) => {
                const st = MATCH_STATUS[m.status] || { label: m.status, color: 'default' as const };
                const place = m.isInformal ? `${m.informalLocation?.name || 'Privatni teren'} (privatni)` : m.fieldId?.name || '—';
                return (
                  <TableRow key={m._id} hover>
                    <TableCell>{fmtDate(m.dateTime)}</TableCell>
                    <TableCell>{getGameTypeName(m.sport)}</TableCell>
                    <TableCell>
                      {place} {m.fieldId?.listingOnly && <Chip size="small" color="warning" label="samo prikaz" sx={{ ml: 0.5 }} />}
                    </TableCell>
                    <TableCell>{m.createdBy?.name || '—'}</TableCell>
                    <TableCell>{m.playersCount}{m.maxPlayers ? `/${m.maxPlayers}` : ''} (min {m.minPlayers ?? '?'})</TableCell>
                    <TableCell><Chip size="small" color={st.color} label={st.label} /></TableCell>
                    <TableCell>{m.courtApproval === 'approved' ? 'Da' : m.courtApproval === 'rejected' ? 'Odbijen' : 'Čeka'}</TableCell>
                    <TableCell align="right">
                      {['open', 'full'].includes(m.status) && <Button size="small" color="error" onClick={() => cancel(m)}>Otkaži</Button>}
                    </TableCell>
                  </TableRow>
                );
              })}
              {matches.length === 0 && (
                <TableRow><TableCell colSpan={8} align="center"><Typography color="text.secondary" py={3}>Nema mečeva.</Typography></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Stack>
  );
}

type AdminGame = {
  _id: string;
  gameId: string;
  name: string;
  category: CategoryId;
  defaultMinPlayers: number;
  defaultMaxPlayers: number;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  requestedBy?: { name?: string; email?: string } | null;
  requestedForField?: { name?: string } | null;
};

const GAME_STATUS: Record<AdminGame['status'], { label: string; color: 'warning' | 'success' | 'default' }> = {
  pending: { label: 'Čeka odobrenje', color: 'warning' },
  approved: { label: 'Odobreno', color: 'success' },
  rejected: { label: 'Odbijeno', color: 'default' },
};

function GameDialog({
  game, open, onClose, onSaved,
}: { game: AdminGame | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<CategoryId>('sport');
  const [min, setMin] = useState('2');
  const [max, setMax] = useState('10');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(game?.name || '');
    setCategory(game?.category || 'sport');
    setMin(String(game?.defaultMinPlayers ?? 2));
    setMax(String(game?.defaultMaxPlayers ?? 10));
    setNote(game?.adminNote || '');
    setError('');
  }, [open, game]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const body = { name, category, defaultMinPlayers: Number(min), defaultMaxPlayers: Number(max), adminNote: note };
      if (game) await api.put(`/api/admin/games/${game._id}`, body);
      else await api.post('/api/admin/games', body);
      onSaved();
    } catch (e) {
      setError(errMsg(e, 'Čuvanje nije uspelo'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{game ? `Uredi: ${game.name}` : 'Nova igra / sport'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField label="Naziv *" value={name} onChange={(e) => setName(e.target.value)} fullWidth size="small" inputProps={{ maxLength: 60 }} />
          <TextField select label="Kategorija *" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)} fullWidth size="small">
            {Object.values(CATEGORY_META).map((c) => <MenuItem key={c.id} value={c.id}>{c.label}</MenuItem>)}
          </TextField>
          <Stack direction="row" spacing={2}>
            <TextField label="Min igrača" type="number" value={min} onChange={(e) => setMin(e.target.value)} size="small" fullWidth />
            <TextField label="Max igrača" type="number" value={max} onChange={(e) => setMax(e.target.value)} size="small" fullWidth />
          </Stack>
          <TextField label="Beleška (interno)" value={note} onChange={(e) => setNote(e.target.value)} size="small" fullWidth multiline minRows={2} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Otkaži</Button>
        <Button variant="contained" onClick={save} disabled={saving || name.trim().length < 2}>Sačuvaj</Button>
      </DialogActions>
    </Dialog>
  );
}

function GamesTab({ notify }: { notify: (m: string, sev?: 'success' | 'error') => void }) {
  const [games, setGames] = useState<AdminGame[] | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; game: AdminGame | null }>({ open: false, game: null });

  const load = useCallback(async () => {
    try {
      const res = await api.get<AdminGame[]>('/api/admin/games');
      setGames(res.data);
      // keep the venue editor's game list in sync with what is approved now
      registerCustomGames(
        res.data.filter((g) => g.status === 'approved').map((g) => ({
          id: g.gameId, name: g.name, category: g.category,
          defaultMinPlayers: g.defaultMinPlayers, defaultMaxPlayers: g.defaultMaxPlayers,
        }))
      );
    } catch (e) {
      notify(errMsg(e, 'Učitavanje nije uspelo'), 'error');
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  const setStatus = async (g: AdminGame, status: AdminGame['status']) => {
    try {
      await api.put(`/api/admin/games/${g._id}`, { status });
      notify(status === 'approved' ? `„${g.name}“ je odobreno` : `„${g.name}“ je odbijeno`);
      load();
    } catch (e) {
      notify(errMsg(e, 'Promena nije uspela'), 'error');
    }
  };

  const remove = async (g: AdminGame) => {
    if (!window.confirm(`Obrisati „${g.name}“?`)) return;
    try {
      await api.delete(`/api/admin/games/${g._id}`);
      notify('Obrisano');
      load();
    } catch (e) {
      notify(errMsg(e, 'Brisanje nije uspelo'), 'error');
    }
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Typography variant="body2" color="text.secondary">
          Ovde dodaješ igre i sportove kojih nema na listi. Predlozi vlasnika mesta čekaju tvoje odobrenje.
        </Typography>
        <Button variant="contained" onClick={() => setDialog({ open: true, game: null })}>Dodaj igru</Button>
      </Stack>
      <Paper variant="outlined">
        {!games ? (
          <Box p={4} display="flex" justifyContent="center"><CircularProgress /></Box>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Naziv</TableCell><TableCell>Kategorija</TableCell><TableCell>Igrači</TableCell>
                <TableCell>Status</TableCell><TableCell>Predložio</TableCell><TableCell align="right">Akcije</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {games.map((g) => (
                <TableRow key={g._id} hover>
                  <TableCell><Typography variant="body2" fontWeight={600}>{g.name}</Typography></TableCell>
                  <TableCell>{CATEGORY_META[g.category]?.label || g.category}</TableCell>
                  <TableCell>{g.defaultMinPlayers}–{g.defaultMaxPlayers}</TableCell>
                  <TableCell><Chip size="small" color={GAME_STATUS[g.status].color} label={GAME_STATUS[g.status].label} /></TableCell>
                  <TableCell>
                    {g.requestedBy ? (
                      <>
                        <Typography variant="caption" display="block">{g.requestedBy.name} ({g.requestedBy.email})</Typography>
                        {g.requestedForField?.name && <Typography variant="caption" color="text.secondary">za mesto: {g.requestedForField.name} (dodaje se pri odobrenju)</Typography>}
                      </>
                    ) : <Typography variant="caption" color="text.secondary">admin</Typography>}
                  </TableCell>
                  <TableCell align="right">
                    {g.status !== 'approved' && <Button size="small" color="success" onClick={() => setStatus(g, 'approved')}>Odobri</Button>}
                    {g.status === 'pending' && <Button size="small" color="warning" onClick={() => setStatus(g, 'rejected')}>Odbij</Button>}
                    <Button size="small" onClick={() => setDialog({ open: true, game: g })}>Uredi</Button>
                    <Button size="small" color="error" onClick={() => remove(g)}>Obriši</Button>
                  </TableCell>
                </TableRow>
              ))}
              {games.length === 0 && (
                <TableRow><TableCell colSpan={6} align="center"><Typography color="text.secondary" py={3}>Nema dodatih igara. Ugrađena lista igara se ne menja ovde.</Typography></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Paper>
      <GameDialog
        game={dialog.game}
        open={dialog.open}
        onClose={() => setDialog({ open: false, game: null })}
        onSaved={() => { setDialog({ open: false, game: null }); notify('Sačuvano'); load(); }}
      />
    </Stack>
  );
}

function StatCard({ title, value, hint }: { title: string; value: number | string; hint?: string }) {
  return (
    <Card variant="outlined" sx={{ minWidth: 200, flex: '1 1 200px' }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">{title}</Typography>
        <Typography variant="h4" fontWeight={800}>{value}</Typography>
        {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
      </CardContent>
    </Card>
  );
}

function OverviewTab({ stats, onGo }: { stats: Stats | null; onGo: (tab: number) => void }) {
  if (!stats) return <Box p={4} display="flex" justifyContent="center"><CircularProgress /></Box>;
  return (
    <Stack spacing={3}>
      {(stats.games?.pending ?? 0) > 0 && (
        <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => onGo(4)}>Pregledaj</Button>}>
          {stats.games?.pending} predloga novih igara čeka tvoje odobrenje.
        </Alert>
      )}
      {stats.fields.hidden > 0 && (
        <Alert severity="warning" action={<Button color="inherit" size="small" onClick={() => onGo(1)}>Pregledaj</Button>}>
          {stats.fields.hidden} mesta čeka tvoje odobrenje i nije vidljivo igračima.
        </Alert>
      )}
      <Typography variant="h6">Korisnici</Typography>
      <Stack direction="row" spacing={2} flexWrap="wrap" sx={{ gap: 2 }}>
        <StatCard title="Ukupno" value={stats.users.total} />
        <StatCard title="Igrači" value={stats.users.players} />
        <StatCard title="Tereni (nalozi)" value={stats.users.courts} />
        <StatCard title="Nepotvrđen e-mail" value={stats.users.unverified} />
      </Stack>
      <Typography variant="h6">Mesta</Typography>
      <Stack direction="row" spacing={2} flexWrap="wrap" sx={{ gap: 2 }}>
        <StatCard title="Ukupno" value={stats.fields.total} />
        <StatCard title="Prikazana na mapi" value={stats.fields.published} />
        <StatCard title="Čekaju odobrenje" value={stats.fields.hidden} />
        <StatCard title="Samo prikaz" value={stats.fields.listing} hint="rezervacije van Plejka" />
        <StatCard title="Partneri" value={stats.fields.partner} />
      </Stack>
      <Typography variant="h6">Mečevi</Typography>
      <Stack direction="row" spacing={2} flexWrap="wrap" sx={{ gap: 2 }}>
        <StatCard title="Ukupno" value={stats.matches.total} />
        <StatCard title="Otvoreni" value={stats.matches.open} />
        <StatCard title="Popunjeni" value={stats.matches.full} />
        <StatCard title="Završeni" value={stats.matches.completed} />
        <StatCard title="Nisu uspeli" value={stats.matches.failed} />
        <StatCard title="Otkazani" value={stats.matches.cancelled} />
        <StatCard title="Čekaju odobrenje terena" value={stats.matches.pendingCourtApproval} />
      </Stack>
    </Stack>
  );
}

// ---------------------------------------------------------------- page
export default function Admin() {
  const theme = useTheme();
  const tooSmall = useMediaQuery(theme.breakpoints.down('lg'));
  const [state, setState] = useState<'loading' | 'forbidden' | 'ok'>('loading');
  const [stats, setStats] = useState<Stats | null>(null);
  const [tab, setTab] = useState(0);
  const [snack, setSnack] = useState<{ msg: string; sev: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, sev: 'success' | 'error' = 'success') => setSnack({ msg, sev }), []);

  const loadStats = useCallback(async () => {
    try {
      const res = await api.get<Stats>('/api/admin/stats');
      setStats(res.data);
      setState('ok');
    } catch (e: any) {
      setState(e?.response?.status === 403 || e?.response?.status === 401 ? 'forbidden' : 'ok');
    }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);
  // refresh the overview numbers whenever the user comes back to it
  useEffect(() => { if (tab === 0 && state === 'ok') loadStats(); }, [tab, state, loadStats]);

  const tabs = useMemo(() => ['Pregled', 'Mesta', 'Korisnici', 'Mečevi', 'Igre'], []);

  if (tooSmall) {
    return (
      <Box p={4}>
        <Alert severity="info">Admin panel je dostupan samo na računaru (širina ekrana od 1200px).</Alert>
      </Box>
    );
  }
  if (state === 'loading') return <Box p={6} display="flex" justifyContent="center"><CircularProgress /></Box>;
  if (state === 'forbidden') {
    return (
      <Box p={4}>
        <Alert severity="error">Nemaš pristup admin panelu.</Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 1400, mx: 'auto', py: 2 }}>
      <Typography variant="h4" fontWeight={800} gutterBottom>Admin panel</Typography>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}>
        {tabs.map((t) => <Tab key={t} label={t} />)}
      </Tabs>
      {tab === 0 && <OverviewTab stats={stats} onGo={setTab} />}
      {tab === 1 && <VenuesTab notify={notify} />}
      {tab === 2 && <UsersTab notify={notify} />}
      {tab === 3 && <MatchesTab notify={notify} />}
      {tab === 4 && <GamesTab notify={notify} />}
      <Snackbar open={Boolean(snack)} autoHideDuration={4000} onClose={() => setSnack(null)}>
        {snack ? <Alert severity={snack.sev} onClose={() => setSnack(null)}>{snack.msg}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
