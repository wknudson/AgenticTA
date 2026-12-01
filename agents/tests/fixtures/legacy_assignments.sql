-- Test-only fixture: the demo assignments seed.sql used to insert (old graded mode).
-- Agent tests reference these ids; the app seed no longer has them.

INSERT INTO assignments (class_id, assignment_name, description, type, max_points, due_date) VALUES
(1, 'Chapter 1 Quiz',          'Linear equations and inequalities',    'quiz',       25,  '2025-09-05T23:59:00.000Z'),
(1, 'Midterm Exam',            'Chapters 1-4 comprehensive exam',      'exam',       100, '2025-10-15T23:59:00.000Z'),
(1, 'Polynomial Homework Set', 'Practice problems on polynomials',     'homework',   20,  '2025-09-19T23:59:00.000Z'),
(2, 'Short Story Analysis',    'Analyze a short story of your choice', 'essay',      50,  '2025-09-12T23:59:00.000Z'),
(2, 'Poetry Response',         'Written response to assigned poems',   'essay',      40,  '2025-10-01T23:59:00.000Z'),
(2, 'Midterm Essay',           'Comparative essay, two novels',        'exam',       100, '2025-10-16T23:59:00.000Z'),
(3, 'Cell Structure Lab',      'Microscopy lab report',                'lab',        50,  '2025-09-10T23:59:00.000Z'),
(3, 'DNA & Genetics Quiz',     'Quiz on chapters 3-4',                 'quiz',       30,  '2025-09-25T23:59:00.000Z'),
(3, 'Ecosystem Research Paper','Research paper on a local ecosystem',  'project',    75,  '2025-11-01T23:59:00.000Z'),
(4, 'Hello World Project',     'First Python program',                 'project',    20,  '2025-09-08T23:59:00.000Z'),
(4, 'Loops & Conditionals HW', 'Coding exercises on control flow',     'homework',   30,  '2025-09-22T23:59:00.000Z'),
(4, 'Final Project',           'Build a small interactive program',    'project',    100, '2025-12-01T23:59:00.000Z');

INSERT INTO student_grades
    (student_id, assignment_id, points_earned, percentage, letter_grade,
     submission_date, graded_date,
     understanding_score, ai_dependency_score, engagement_score)
VALUES
(1, 1,  23,   92.0, 'A',  '2025-09-05T18:30:00.000Z', '2025-09-07T09:00:00.000Z', 8.5, 2.0, 9.0),
(1, 2,  88,   88.0, 'B+', '2025-10-15T20:00:00.000Z', '2025-10-18T10:00:00.000Z', 8.0, 2.5, 8.5),
(1, 3,  19,   95.0, 'A',  '2025-09-18T22:45:00.000Z', '2025-09-20T09:00:00.000Z', 9.0, 1.5, 9.5);

INSERT INTO student_metrics
    (student_id, class_id, week_number, week_start_date, week_end_date,
     understanding_score, ai_dependency_score, engagement_score, notes)
VALUES
(1, 1, 1, '2025-08-25', '2025-08-29', 8.0, 2.0, 9.0, 'Strong start, participates actively.'),
(1, 1, 2, '2025-09-01', '2025-09-05', 8.5, 2.0, 9.0, NULL),
(1, 1, 3, '2025-09-08', '2025-09-12', 8.5, 1.5, 9.5, 'Showed improvement on polynomials.');

