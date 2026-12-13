import { useEffect, useId, useRef, useState } from 'react';
import { SOCIAL_PLATFORMS, normalizeSocialLink } from '../../utils/socialLinks';
import styles from './EditProfile.module.css';
import ChangePassword from './ChangePassword';
import { Avatar, PageHeader, Screen, cx, ui } from '../shared/ui';
import { CameraIcon, CheckIcon, LinkIcon, MailIcon, PhoneIcon, PinIcon, UserIcon } from '../BoarderHome/icons';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^(\+?63|0)9\d{9}$/;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const PHOTO_TYPES = /^image\/(jpeg|png|webp)$/;

// Field errors before saving; social links use the same rules as the server (utils/socialLinks.js).
const validate = (form) => ({
  name: form.name.trim() ? '' : 'Enter your full name.',
  email: !form.email.trim() ? 'Enter your email.' : EMAIL_PATTERN.test(form.email.trim()) ? '' : 'Enter a valid email address.',
  phone: !form.phone.trim() || PHONE_PATTERN.test(form.phone.replace(/[\s()-]/g, '')) ? '' : 'Use a PH mobile number, like +63 917 123 4567.',
  ...Object.fromEntries(SOCIAL_PLATFORMS.map(({ key }) => [key, normalizeSocialLink(key, form[key]).error ?? ''])),
});

function Field({ id, label, icon: FieldIcon, error, hint, multiline, className, ...inputProps }) {
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx(ui.field, className)}>
      <label htmlFor={id} className={ui.label}>{label}</label>
      <div className={cx(ui.inputWrap, multiline && ui.textareaWrap, error && styles.invalid)}>
        {FieldIcon && <FieldIcon size={20} />}
        {multiline
          ? <textarea id={id} className={ui.textarea} aria-describedby={describedBy} {...inputProps} />
          : <input id={id} className={ui.input} aria-invalid={Boolean(error)} aria-describedby={describedBy} {...inputProps} />}
      </div>
      {hint && <p id={`${id}-hint`} className={styles.hint}>{hint}</p>}
      {error && <p id={`${id}-error`} className={ui.fieldError}>{error}</p>}
    </div>
  );
}

/* onSave(profile, { photoFile, removePhoto }) saves to the server (App.js → api/profile.js) and may reject
   with the server's message and the field it is about. */
export default function EditProfile({ session, nav, profile, onCancel, onSave, onChangePassword }) {
  const id = useId();
  const isOwner = session?.role === 'owner';
  const fileRef = useRef(null);
  const [form, setForm] = useState({
    name: '', bio: '', email: '', phone: '', school: '', address: '',
    facebook: '', instagram: '', messenger: '', photo: null,
    ...profile,
  });
  const [errors, setErrors] = useState({});
  const [photoError, setPhotoError] = useState('');
  const [photoFile, setPhotoFile] = useState(null); // a newly chosen picture, uploaded on save
  const [removePhoto, setRemovePhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // The preview of a newly chosen picture is a temporary object URL; free it when it is replaced.
  useEffect(() => {
    const preview = form.photo;
    return () => { if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview); };
  }, [form.photo]);

  const set = (key) => (e) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!PHOTO_TYPES.test(file.type)) return setPhotoError('Choose a JPG, PNG or WebP image.');
    if (file.size > MAX_PHOTO_BYTES) return setPhotoError('That image is over 5 MB.');
    setPhotoError('');
    setPhotoFile(file);
    setRemovePhoto(false);
    setForm((prev) => ({ ...prev, photo: URL.createObjectURL(file) }));
    return undefined;
  };

  const clearPhoto = () => {
    setPhotoFile(null);
    setRemovePhoto(true);
    setForm((prev) => ({ ...prev, photo: null }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const next = validate(form);
    setErrors(next);
    setFormError('');
    const firstInvalid = Object.keys(next).find((k) => next[k]);
    if (firstInvalid) {
      document.getElementById(`${id}-${firstInvalid}`)?.focus();
      return;
    }
    // Social links are saved as full https:// links (e.g. "facebook.com/ana" → "https://facebook.com/ana").
    const links = Object.fromEntries(SOCIAL_PLATFORMS.map(({ key }) => [key, normalizeSocialLink(key, form[key]).url]));
    setForm((prev) => ({ ...prev, ...links }));
    setSaving(true);
    try {
      await onSave?.({ ...form, ...links, name: form.name.trim(), email: form.email.trim() }, { photoFile, removePhoto });
    } catch (error) {
      setSaving(false);
      if (error.field === 'photo') setPhotoError(error.message);
      else if (error.field && document.getElementById(`${id}-${error.field}`)) {
        setErrors((prev) => ({ ...prev, [error.field]: error.message }));
        document.getElementById(`${id}-${error.field}`)?.focus();
      } else setFormError(error.message || 'Your profile could not be saved. Please try again.');
    }
  };

  return (
    <Screen session={session} nav={nav} active="profile" mainClassName={styles.page}>
      <div className={styles.column}>
        <PageHeader
          title="Edit profile"
          subtitle="Update your name, picture, bio and social links."
          onBack={onCancel}
          backLabel="Back to profile"
        />

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <div className={styles.photoRow}>
            <Avatar
              name={form.name || '?'}
              src={form.photo}
              size={96}
              color={isOwner ? '#ffc72c' : '#e5383b'}
              textColor={isOwner ? '#0a0a0a' : undefined}
            />
            <div className={styles.photoText}>
              <p className={styles.photoTitle}>Profile picture</p>
              <p className={styles.photoHint}>JPG, PNG or WebP, up to 5 MB</p>
              <div className={styles.photoActions}>
                <button type="button" className={cx(ui.btn, ui.btnSmall, ui.btnSoft)} onClick={() => fileRef.current?.click()}>
                  <CameraIcon size={20} /> Upload new photo
                </button>
                {form.photo && (
                  <button
                    type="button"
                    className={cx(ui.btn, ui.btnSmall, ui.btnOutlineDanger)}
                    onClick={clearPhoto}
                  >
                    Remove
                  </button>
                )}
              </div>
              {photoError && <p className={ui.fieldError} role="alert">{photoError}</p>}
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickPhoto} aria-label="Choose a profile picture" />
            </div>
          </div>

          <Field id={`${id}-name`} label="Full name" icon={UserIcon} error={errors.name}
            value={form.name} onChange={set('name')} autoComplete="name" />

          <Field id={`${id}-bio`} label="Bio" multiline value={form.bio} onChange={set('bio')} maxLength={400}
            placeholder={isOwner ? 'Tell boarders about you and your boarding house.' : 'Tell owners a bit about yourself.'} />

          <div className={styles.twoCol}>
            <Field id={`${id}-email`} label="Email" icon={MailIcon} error={errors.email} type="email"
              value={form.email} readOnly hint="Your email is your log-in and can’t be changed here." autoComplete="email" />
            <Field id={`${id}-phone`} label="Contact number" icon={PhoneIcon} error={errors.phone} type="tel"
              value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="+63 917 123 4567" />
          </div>

          {isOwner ? (
            <Field id={`${id}-address`} label="Address" icon={PinIcon} value={form.address} onChange={set('address')}
              autoComplete="street-address" />
          ) : (
            <Field id={`${id}-school`} label="School" icon={PinIcon} value={form.school} onChange={set('school')} />
          )}

          <h2 className={styles.sectionTitle}>Social links</h2>
          <p className={styles.hint}>Paste your profile link or just your username. We add https:// for you.</p>
          {SOCIAL_PLATFORMS.map(({ key, label, example }) => (
            <Field key={key} id={`${id}-${key}`} label={label} icon={LinkIcon} error={errors[key]} value={form[key]}
              onChange={set(key)} placeholder={example} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          ))}

          {formError && <p className={ui.fieldError} role="alert">{formError}</p>}

          <div className={styles.actions}>
            <button type="button" className={cx(ui.btn, ui.btnOutlineMuted)} onClick={onCancel}>Cancel</button>
            <button type="submit" className={cx(ui.btn, ui.btnGreen, styles.save)} disabled={saving} aria-busy={saving}>
              <CheckIcon size={20} /> {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>

        {onChangePassword && <ChangePassword onChangePassword={onChangePassword} />}
      </div>
    </Screen>
  );
}
