import { Alert, Button, Stack, Typography } from '@mui/material';
import PhoneIcon from '@mui/icons-material/Phone';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import type { Field } from '../types';

type Props = {
  field?: Pick<Field, 'listingOnly' | 'contactPhone' | 'contactEmail' | 'contactLabel' | 'address' | 'description'> | null;
  compact?: boolean;
};

/**
 * Shown for fields that are only listed (not yet a Plejko partner): reservations
 * and availability are NOT handled by the app, players must contact the venue.
 */
export default function FieldContactNotice({ field, compact }: Props) {
  if (!field?.listingOnly) return null;
  const phoneHref = field.contactPhone ? `tel:${field.contactPhone.replace(/[^\d+]/g, '')}` : null;
  return (
    <Alert severity="info" sx={{ borderRadius: '12px', alignItems: 'flex-start' }}>
      <Stack spacing={1}>
        {field.description && (
          <Typography variant={compact ? 'caption' : 'body2'}>{field.description}</Typography>
        )}
        <Typography variant={compact ? 'caption' : 'body2'} sx={{ fontWeight: 600 }}>
          Ovaj teren još ne prima rezervacije preko Plejka.
        </Typography>
        <Typography variant={compact ? 'caption' : 'body2'}>
          Pre meča kontaktiraj teren da rezervišeš termin ili proveriš da li je slobodan.
          {field.contactLabel ? ` Kontakt: ${field.contactLabel}.` : ''}
        </Typography>
        {(phoneHref || field.contactEmail) && (
          <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ gap: 1 }}>
            {phoneHref && (
              <Button size="small" variant="outlined" startIcon={<PhoneIcon />} href={phoneHref}>
                {field.contactPhone}
              </Button>
            )}
            {field.contactEmail && (
              <Button size="small" variant="outlined" startIcon={<MailOutlineIcon />} href={`mailto:${field.contactEmail}`}>
                E-mail
              </Button>
            )}
          </Stack>
        )}
      </Stack>
    </Alert>
  );
}
