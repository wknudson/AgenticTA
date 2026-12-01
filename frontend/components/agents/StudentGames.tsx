import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fetchStudentGames, StudentStudyActivity, submitStudentGameRatings } from '../../services/api';
import { MATCH_DRAG_TYPE, matchingDropIndex } from './matchDrop';

interface Props { classId: number; token: string }

// Remount practice state whenever the class or signed-in student changes.
const StudentGames: React.FC<Props> = (props) => <StudentGamesSession key={`${props.classId}:${props.token}`} {...props} />;

const StudentGamesSession: React.FC<Props> = ({ classId, token }) => {
  const [activities, setActivities] = useState<StudentStudyActivity[]>([]);
  const [activityIndex, setActivityIndex] = useState(0);
  const [cardIndex, setCardIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [matchChoice, setMatchChoice] = useState('');
  const [fillAnswer, setFillAnswer] = useState('');
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(true);

  const resetCard = () => {
    setShowAnswer(false);
    setMatchChoice('');
    setFillAnswer('');
  };
  const selectActivity = (index: number) => {
    if (submitting.current) return;
    setActivityIndex(index);
    setCardIndex(0);
    resetCard();
    setComplete(false);
    setMessage('');
  };

  useEffect(() => {
    let active = true;
    mounted.current = true;
    fetchStudentGames(classId, token)
      .then((items) => { if (active) setActivities(items.filter((a) => ['flashcards', 'matching', 'fill_in'].includes(a.kind))); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load study games.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; mounted.current = false; };
  }, [classId, token]);

  const activity = activities[activityIndex];
  const card = activity?.items[cardIndex];
  const matchingOptions = useMemo(() => {
    if (!activity || activity.kind !== 'matching') return [];
    const options = [...activity.items];
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    return options;
  }, [activity]);

  const rate = async (selfRating?: boolean) => {
    if (!activity || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setMessage('');
    try {
      const response = activity.kind === 'flashcards'
        ? { itemIndex: cardIndex, known: Boolean(selfRating) }
        : { itemIndex: cardIndex, answer: activity.kind === 'matching' ? matchChoice : fillAnswer };
      const results = await submitStudentGameRatings(classId, activity.activityId, token, [response]);
      if (!mounted.current) return;
      const known = results[0].correct;
      resetCard();
      const feedback = activity.kind === 'flashcards'
        ? (known ? 'Marked as known.' : `Review this answer: ${card?.back}`)
        : (known ? 'Correct.' : `Answer: ${card?.back}`);
      if (cardIndex + 1 < activity.items.length) {
        setCardIndex((i) => i + 1);
        setMessage(`${feedback} Next card.`);
      } else if (activityIndex + 1 < activities.length) {
        setActivityIndex((i) => i + 1);
        setCardIndex(0);
        setMessage(`${feedback} Starting the next set.`);
      } else {
        setComplete(true);
        setMessage(`${feedback} Set complete.`);
      }
    } catch (err) {
      if (mounted.current) setMessage(err instanceof Error ? err.message : 'Could not save your rating.');
    } finally {
      submitting.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const checkAnswer = () => {
    if (!activity || !card) return;
    void rate();
  };

  if (loading) return <p className="text-sm text-gray-500">Loading study games…</p>;
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!activity || !card) return <p className="text-sm text-gray-600">No published study games yet.</p>;
  if (complete) return <section className="space-y-3" aria-label="Study games">
    <h2 className="text-lg font-bold text-gray-900">Practice complete</h2>
    <p role="status" className="text-sm text-gray-700">{message}</p>
    <button type="button" onClick={() => selectActivity(activityIndex)}
      className="rounded-xl bg-gray-900 px-4 py-3 font-medium text-white">Practice this set again</button>
    {activities.length > 1 && <button type="button" onClick={() => selectActivity(0)}
      className="rounded-xl border border-gray-300 px-4 py-3 font-medium">Practice all sets again</button>}
  </section>;

  return (
    <section className="space-y-3" aria-label="Study games">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-lg font-bold text-gray-900">Practice: {activity.title}</h2>
          <p className="text-sm text-gray-600">Card {cardIndex + 1} of {activity.items.length}</p></div>
        {activities.length > 1 && <select aria-label="Choose study set" value={activityIndex} disabled={saving}
          onChange={(e) => selectActivity(Number(e.target.value))}
          className="rounded-lg border border-gray-300 px-2 py-1 text-sm">
          {activities.map((a, i) => <option key={a.activityId} value={i}>{a.title}</option>)}
        </select>}
      </div>
      {activity.kind === 'flashcards' ? <>
        <button type="button" disabled={saving} onClick={() => setShowAnswer((v) => !v)}
          className="w-full min-h-40 rounded-2xl border border-gray-200 bg-white p-6 text-left shadow-sm hover:border-gray-400">
          <span className="block text-xs uppercase tracking-wide text-gray-500">{showAnswer ? 'Answer' : 'Prompt · tap to reveal'}</span>
          <span className="mt-3 block text-xl font-semibold text-gray-900">{showAnswer ? card.back : card.front}</span>
        </button>
        {showAnswer && <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => rate(false)} disabled={saving} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 font-medium text-amber-900 disabled:opacity-50">Practice again</button>
          <button type="button" onClick={() => rate(true)} disabled={saving} className="rounded-xl bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50">Know it</button>
        </div>}
      </> : activity.kind === 'matching' ? <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
        <p className="font-semibold text-gray-900">Match this term</p><p className="text-lg">{card.front}</p>
        <p id="matching-help" className="text-sm text-gray-600">Drag a definition into the answer area, or tap a definition to select it. You can also use Tab and Enter.</p>
        <div role="group" aria-label="Matching definitions" aria-describedby="matching-help" className="grid gap-2 sm:grid-cols-2">
          {matchingOptions.map((option, index) => <button key={`${index}-${option.back}`} type="button"
            disabled={saving} draggable={!saving} aria-pressed={matchChoice === option.back}
            onClick={() => setMatchChoice(option.back)}
            onDragStart={(event) => {
              event.dataTransfer.setData(MATCH_DRAG_TYPE, JSON.stringify({ activityId: activity.activityId, cardIndex, optionIndex: index }));
              event.dataTransfer.effectAllowed = 'copy';
            }}
            className={`rounded-lg border p-3 text-left disabled:opacity-50 ${matchChoice === option.back ? 'border-green-700 bg-green-50' : 'border-gray-300 bg-white'}`}>
            {option.back}
          </button>)}
        </div>
        <div aria-label="Matching answer area" role="status" aria-live="polite"
          onDragOver={(event) => {
            if (!saving && event.dataTransfer.types.includes(MATCH_DRAG_TYPE)) {
              event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (saving) return;
            const index = matchingDropIndex(event.dataTransfer.getData(MATCH_DRAG_TYPE), activity.activityId, cardIndex, matchingOptions.length);
            if (index !== null) setMatchChoice(matchingOptions[index].back);
          }}
          className="min-h-20 rounded-xl border-2 border-dashed border-gray-400 bg-gray-50 p-4">
          {matchChoice ? `Selected definition: ${matchChoice}` : 'Drop your definition here'}
        </div>
        <button type="button" onClick={checkAnswer} disabled={!matchChoice || saving}
          className="rounded-xl bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50">Check match</button>
      </div> : <div className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
        <p className="text-lg font-medium text-gray-900">{card.front}</p>
        <input aria-label="Fill in the blank answer" disabled={saving} maxLength={500} value={fillAnswer} onChange={(e) => setFillAnswer(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && fillAnswer.trim() && !saving) checkAnswer(); }}
          placeholder="Type the missing answer" className="w-full rounded-lg border border-gray-300 p-3" />
        <button type="button" onClick={checkAnswer} disabled={!fillAnswer.trim() || saving}
          className="rounded-xl bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50">Check answer</button>
      </div>}
      {message && <p role="status" className="text-sm text-gray-700">{message}</p>}
      <p className="text-xs text-gray-500">Practice feedback does not affect your grade.</p>
    </section>
  );
};

export default StudentGames;
