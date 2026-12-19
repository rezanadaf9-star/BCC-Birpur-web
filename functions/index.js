'use strict';
// BCC Cloud Functions entry point. Modules are added as each part of the portal is migrated.
const sessions = require('./lib/sessions');
const users = require('./lib/users');
const notifications = require('./lib/notifications');
const classes = require('./lib/classes');
const attendance = require('./lib/attendance');

const calendarAdmin = require('./lib/calendar-admin');
const exams = require('./lib/exams');
const fees = require('./lib/fees');
const content = require('./lib/content');
const answers = require('./lib/answers');
const meetings = require('./lib/meetings');
const community = require('./lib/community');
const quizzes = require('./lib/quizzes');
const dashboard = require('./lib/dashboard');

exports.registerSession = sessions.registerSession;
exports.logoutSession = sessions.logoutSession;
exports.revokeMySession = sessions.revokeMySession;
exports.touchSession = sessions.touchSession;

exports.adminUsers = users.adminUsers;
exports.updateStudent = users.updateStudent;
exports.getAdmissionSignature = users.getAdmissionSignature;
exports.updateTeacher = users.updateTeacher;
exports.setProfilePhoto = users.setProfilePhoto;
exports.uploadWebProfilePhoto = users.uploadWebProfilePhoto;
exports.readStudentPhoto = require('./lib/student-photos').readStudentPhoto;
exports.setMyGoal = users.setMyGoal;
for (const k of [
    'markNotificationsSeen',
    'studentPortalCounts',
    'subscribePush',
    'unsubscribePush',
    'saveAnnouncement',
    'setAnnouncementActive',
    'deleteAnnouncement',
    'processAnnouncements',
    'reconcilePushSubscriptions',
    'changeMyPassword'
]) exports[k] = notifications[k];
exports.createAcademicSession = classes.createAcademicSession;
exports.deleteSubject = classes.deleteSubject;
exports.seedClasses = classes.seedClasses;
exports.facultySave = classes.facultySave;
exports.facultyDelete = classes.facultyDelete;
for (const k of [
    'saveClassAttendance',
    'getClassAttendance',
    'attendanceSummary',
    'attendanceMonth',
    'lowAttendance',
    'attendanceNotice'
]) exports[k] = attendance[k];

for (const k of [
    'getAttendanceCalendarSettings',
    'saveAttendanceWeeklyRule',
    'saveAttendanceDateOverride',
    'deleteAttendanceDateOverride'
]) exports[k] = calendarAdmin[k];
exports.currentSessionId = classes.currentSessionId;
for (const k of [
    'createExam',
    'saveExamMarks',
    'correctMarks',
    'declareResult',
    'archiveExam',
    'updateExamFullMarks',
    'getGradesheets',
    'saveYearlyEvaluation',
    'promoteClass',
    'pendingResultPopup',
    'ackResultPopup'
]) exports[k] = exams[k];
for (const k of [
    'saveFeeStructure',
    'deleteFeeStructure',
    'generateInvoices',
    'adjustInvoice',
    'recordFeePayment',
    'getFeeReceipts'
]) exports[k] = fees[k];
for (const k of [
    'saveContent',
    'updateContent',
    'deleteContent',
    'lectureSetStatus',
    'lectureReschedule',
    'postLectureComment',
    'processLectureReminders'
]) exports[k] = content[k];
const mediaReaders = require('./lib/media-readers');
exports.readAlumniPhoto = mediaReaders.readAlumniPhoto;
exports.uploadAlumniPhoto = mediaReaders.uploadAlumniPhoto;
exports.readEnoteImage = mediaReaders.readEnoteImage;
exports.readContentFile = require('./lib/private-files').readContentFile;
const publicQuizzes = require('./lib/public-quizzes');
exports.listPublicQuizzes = publicQuizzes.listPublicQuizzes;
exports.startPublicQuiz = publicQuizzes.startPublicQuiz;
exports.submitPublicQuiz = publicQuizzes.submitPublicQuiz;
const enotes = require('./lib/bcc-enotes');
for (const k of ['bccEnotesSave', 'bccEnotesDelete', 'bccEnotesDocx']) exports[k] = enotes[k];
exports.saveAnswerSheet = answers.saveAnswerSheet;
exports.deleteAnswerSheet = answers.deleteAnswerSheet;
for (const k of [
    'createMeeting',
    'meetingSetStatus',
    'meetingReschedule',
    'myMeetings',
    'staffMeetings',
    'meetingAttendance',
    'setMeetingStaff',
    'joinMeeting',
    'leaveMeeting',
    'processMeetingReminders'
]) exports[k] = meetings[k];
for (const k of [
    'postDiscussionMessage',
    'deleteLectureComment',
    'super15AddMembers',
    'saveSuper15Material',
    'deleteSuper15Material'
]) exports[k] = community[k];
for (const k of [
    'createQuiz',
    'updateQuiz',
    'setQuizActive',
    'deleteQuiz',
    'saveQuestion',
    'deleteQuestion',
    'importQuestions',
    'startQuiz',
    'submitQuiz',
    'getAttemptResult',
    'processQuizBoards',
    'studentMonitoring'
]) exports[k] = quizzes[k];
exports.dashboardStats = dashboard.dashboardStats;
exports.studentDashboard = dashboard.studentDashboard;
exports.classStudents = dashboard.classStudents;

exports.publicResults = require('./lib/public-results').publicResults;
exports.boardResults = require('./lib/public-results').boardResults;

// Metadata changes do not re-trigger an object-finalized event.
const { onObjectFinalized } = require('firebase-functions/v2/storage');
const downloadTokens = require('./lib/download-tokens');
exports.protectPrivateUpload = onObjectFinalized({
    region: require('./lib/common').REGION, maxInstances: 3, retry: false
}, async ({ data }) => {
    if (!downloadTokens.isPrivate(data.name)) return;
    const bucket = require('firebase-admin').storage().bucket();
    if (data.bucket !== bucket.name) return;
    await downloadTokens.protect(bucket.file(data.name), true);
});
