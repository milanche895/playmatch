'use client';

import { useEffect, useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import api from '../lib/api';
import { CATEGORY_LIST, type CategoryId } from '../constants/games';

/** Court owner asks for a game/sport that is missing; an admin has to approve it. */
export default function GameRequestDialog({
  open, onClose, fieldId,
}: { open: boolean; onClose: () => void; fieldId?: string }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<CategoryId>('sport');
  const [min, setMin] = useState('2');
  const [max, setMax] = useState('10');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) { setName(''); setCategory('sport'); setMin('2'); setMax('10'); setError(''); setSent(false); }
  }, [open]);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await api.post('/api/games/requests', {
        name, category, fieldId: fieldId || undefined,
        defaultMinPlayers: Number(min), defaultMaxPlayers: Number(max),
      });
      setSent(true);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Slanje predloga nije uspelo');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Predloži novu igru / sport</DialogTitle>
      <DialogContent>
        {sent ? (
          <Alert severity="success" sx={{ mt: 1 }}>
            Predlog je poslat. Čim ga admin odobri, igra će se pojaviti na listi
            {fieldId ? ' i automatski biće dodata ovom mestu.' : '.'}
          </Alert>
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Ako igre koju nudiš nema na listi, predloži je. Pregleda je admin pre nego što postane vidljiva.
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Naziv igre *" value={name} onChange={(e) => setName(e.target.value)} fullWidth inputProps={{ maxLength: 60 }} />
            <TextField select label="Kategorija *" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)} fullWidth>
              {CATEGORY_LIST.map((c) => <MenuItem key={c.id} value={c.id}>{c.label}</MenuItem>)}
            </TextField>
            <Stack direction="row" spacing={2}>
              <TextField label="Min igrača" type="number" value={min} onChange={(e) => setMin(e.target.value)} fullWidth />
              <TextField label="Max igrača" type="number" value={max} onChange={(e) => setMax(e.target.value)} fullWidth />
            </Stack>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{sent ? 'Zatvori' : 'Otkaži'}</Button>
        {!sent && <Button variant="contained" onClick={submit} disabled={saving || name.trim().length < 2}>Pošalji predlog</Button>}
      </DialogActions>
    </Dialog>
  );
}
