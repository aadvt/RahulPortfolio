'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { ArrowUpRight, Check, Film, Images, RotateCcw, LockKeyhole, ArrowLeft, ArrowRight, Play, Maximize2, Eye, EyeOff, Link2, Upload, RotateCw, ImageIcon } from 'lucide-react';
import { imageUrl, printSlots, videoId, playlistId, type Catalog } from '@/components/studio/catalog';
import { publish } from './actions';
import css from './editor.module.css';

function checkImage(src: string) {
  return new Promise<void>((resolve, reject) => {
    const img = new Image();
    const timer = window.setTimeout(() => reject(Error()), 15000);
    img.crossOrigin = 'anonymous';
    img.onload = () => { clearTimeout(timer); resolve(); };
    img.onerror = () => { clearTimeout(timer); reject(Error()); };
    img.src = src;
  });
}

export default function Editor({ initial, setup }: { initial: Catalog; setup: string }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [video, setVideo] = useState(true);
  const [index, select] = useState(0);
  const [preview, setPreview] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [busy, start] = useTransition();
  const film = draft.videos[index];
  const src = video ? film.cover : draft.photos[index];
  const id = video && videoId(film.url);
  const changed = (isVideo: boolean, i: number) => isVideo ?
    JSON.stringify(saved.videos[i]) !== JSON.stringify(draft.videos[i]) : saved.photos[i] !== draft.photos[i];
  const count = draft.videos.filter((_, i) => changed(true, i)).length +
    draft.photos.filter((_, i) => changed(false, i)).length + Number(saved.playlist !== draft.playlist);
  const total = video ? draft.videos.length : draft.photos.length;
  const number = (i: number) => String(i).padStart(2, '0');
  const title = (i: number) => video ? (i === 0 ? 'Showreel' : 'Film ' + (i+1)) : 'Photo ' + (i+1);
  const choose = (i: number, isVideo = video) => {
    document.getElementById('slot-' + i)?.scrollIntoView({block:'nearest', inline:'nearest'});
    select(i); setVideo(isVideo); setPreview(''); setError(''); setSuccess(false);
  };
  function update(fields: Partial<typeof film>) {
    setError(''); setSuccess(false); setPreview('');
    setDraft(video ? { ...draft, videos: draft.videos.map((item,i) => i === index ? {...item, ...fields} : item) } :
      { ...draft, photos: draft.photos.map((item,i) => i === index ? fields.cover! : item) });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = String(new FormData(form).get('password'));
    setSuccess(false); setError('');
    start(async () => {
      try {
        if (draft.playlist && !playlistId(draft.playlist)) {
          setError('Use a public Spotify playlist URL.');
          return;
        }
        const ids = new Set<string>();
        for (let i = 0; i < draft.videos.length; i++) {
          const item = draft.videos[i];
          const key = videoId(item.url);
          if (!key || ids.has(key)) {
            choose(i, true);
            setError(key ? 'This video is already in the library.' : 'Use a public Vimeo link.');
            return;
          }
          ids.add(key);
        }
        for (const isFilm of [true,false]) {
          const urls = isFilm ? draft.videos.map(v => v.cover) : draft.photos;
          for (const [i, url] of urls.entries()) {
            if (url === (isFilm ? saved.videos[i].cover : saved.photos[i])) continue;
            try {
              if (!imageUrl(url)) throw Error();
              await checkImage(url);
            } catch {
              choose(i, isFilm);
              setError('Image unavailable. Use a direct HTTPS image link that allows cross-origin loading.');
              return;
            }
          }
        }
        const result = await publish(password, draft, saved);
        if (!result.data) { setError(result.error); return; }
        setDraft(result.data); setSaved(result.data); setSuccess(true); form.reset();
      } catch { setError('Could not publish. Check your connection and try again.'); }
    });
  }

  return <main className={css.page}>
    <header><strong>RAHUL<sup>*</sup></strong>
      <a href="/" target="_blank" rel="noreferrer">Portfolio <ArrowUpRight size={15}/></a><a href="/room" target="_blank" rel="noreferrer">View room <ArrowUpRight size={16}/></a></header>
    <div className={css.heading}><h1>Media library<span>.</span></h1>
    <div className={css.tabs}>
      <button aria-pressed={video} onClick={() => choose(0,true)}><Film size={17}/>Videos <small>{draft.videos.length}</small></button>
      <button aria-pressed={!video} onClick={() => choose(0,false)}><Images size={17}/>Photos <small>{draft.photos.length}</small></button>
    </div></div>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <div className={css.list}>
          {(video ? draft.videos.map(v=>v.cover) : draft.photos).map((url,i) =>
            <button type="button" id={'slot-'+i} key={i} aria-pressed={index===i} onClick={()=>choose(i)}>
              {imageUrl(url) && <img alt="" src={url} referrerPolicy="no-referrer"/>}
              <span>{title(i)}{!video && printSlots.includes(i) && <small>Camera</small>}</span>
              {changed(video,i) ? <i aria-label="Edited"/> : <small>{number(i+1)}</small>}
            </button>)}
        </div>
        <div className={css.stage}>
          <div className={css.preview}>
            {video && preview && id === preview ? <iframe data-rotate={film.rotate} title="Video preview" src={'https://player.vimeo.com/video/'+id+'?autoplay=1&dnt=1'} allow="autoplay; fullscreen" allowFullScreen/> :
              imageUrl(src) && <img src={src} crossOrigin="anonymous" alt="Preview" />}
            {id && !preview && <button type="button" className={css.play} aria-label="Preview video" title="Preview video" onClick={()=>setPreview(id)}>
              <Play size={23} fill="currentColor" aria-hidden/>
            </button>}
          </div>
          <div className={css.transport}>
            <button type="button" aria-label="Previous" title="Previous" onClick={()=>choose((index+total-1)%total)}><ArrowLeft size={19}/></button>
            <span>{number(index+1)} <small>/ {number(total)}</small></span>
            <button type="button" aria-label="Next" title="Next" onClick={()=>choose((index+1)%total)}><ArrowRight size={19}/></button>
            {preview && <button type="button" onClick={()=>setPreview('')}>Show cover</button>}
            <button type="button" aria-label="Full screen" title="Full screen" onClick={e=>e.currentTarget.parentElement?.parentElement?.requestFullscreen?.()}><Maximize2 size={17}/></button>
          </div>
        </div>
        <div className={css.edit}>
          <div className={css.row}>
            <h2>{title(index)}</h2>
            <button type="button" disabled={!changed(video,index)} onClick={()=>update(video ? saved.videos[index] : {cover:saved.photos[index]})}>
              <RotateCcw size={14}/>Undo
            </button>
          </div>
          {video && <label><Link2 size={15}/> Vimeo URL<input value={film.url} onChange={e=>update({url:e.target.value.trim()})} placeholder="https://vimeo.com/..."/></label>}
          <label><ImageIcon size={15}/> {video ? 'Cover URL' : 'Photo URL'}<input value={src} onChange={e=>update({cover:e.target.value.trim()})} placeholder="https://..."/></label>
          {video && <label className={css.rotate}><RotateCw size={15}/>Rotate 270&deg;<input type="checkbox" checked={film.rotate} onChange={e=>update({rotate:e.target.checked})}/></label>}
          <label>Spotify playlist<input type="url" value={draft.playlist ?? ''} onChange={e=>{setDraft({...draft, playlist:e.target.value.trim()});setSuccess(false);setError('');}} placeholder="https://open.spotify.com/playlist/..." /></label>
          <div className={css.publish}>
            <label><LockKeyhole size={15}/> Password<input name="password" type={reveal?'text':'password'} placeholder="Publishing password" required autoComplete="current-password"/></label>
            <button className={css.eye} aria-label={reveal?'Hide password':'Show password'} title={reveal?'Hide password':'Show password'} type="button" onClick={()=>setReveal(!reveal)}>{reveal?<EyeOff size={17}/>:<Eye size={17}/>}</button>
            <button disabled={!count || !!setup} type="submit"><Upload size={17}/>{busy ? 'Publishing...' : count ? 'Publish ('+count+')' : 'Publish'}</button>
          </div>
          {(setup || error) && <p role="alert">{setup || error}</p>}
          {success && <p role="status"><Check size={16}/> Published</p>}
        </div>
      </fieldset>
    </form>
  </main>;
}
