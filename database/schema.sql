-- SQL Server schema & seed script for classesDB
-- Instance: (localdb)\MSSQLLocalDB

IF DB_ID('classesDB') IS NULL
BEGIN
    CREATE DATABASE classesDB;
END
GO

USE classesDB;
GO

IF OBJECT_ID('dbo.Registrations', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Registrations (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(100) NOT NULL,
        PasswordHash NVARCHAR(255) NOT NULL,
        Phone NVARCHAR(20) NOT NULL,
        Email NVARCHAR(150) NOT NULL UNIQUE,
        Course NVARCHAR(100) NOT NULL,
        OtherCourse NVARCHAR(150) NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT GETDATE()
    );
END
GO

IF OBJECT_ID('dbo.Exams', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.Exams (
        ExamCode NVARCHAR(20) PRIMARY KEY,
        Title NVARCHAR(150) NOT NULL,
        TotalMarks INT NOT NULL DEFAULT 10
    );
END
GO

IF OBJECT_ID('dbo.ExamQuestions', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ExamQuestions (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        ExamCode NVARCHAR(20) NOT NULL FOREIGN KEY REFERENCES dbo.Exams(ExamCode),
        QuestionNumber INT NOT NULL,
        QuestionText NVARCHAR(500) NOT NULL,
        OptionA NVARCHAR(200) NOT NULL,
        OptionB NVARCHAR(200) NOT NULL,
        OptionC NVARCHAR(200) NOT NULL,
        OptionD NVARCHAR(200) NOT NULL,
        CorrectAnswer NVARCHAR(200) NOT NULL,
        CONSTRAINT UQ_ExamQuestions_Exam_QNum UNIQUE (ExamCode, QuestionNumber)
    );
END
GO

IF OBJECT_ID('dbo.ExamResults', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ExamResults (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        StudentId INT NULL FOREIGN KEY REFERENCES dbo.Registrations(Id),
        StudentName NVARCHAR(100) NOT NULL,
        ExamCode NVARCHAR(20) NOT NULL FOREIGN KEY REFERENCES dbo.Exams(ExamCode),
        Score INT NOT NULL,
        TotalQuestions INT NOT NULL,
        PhotoPath NVARCHAR(300) NULL,
        AnswersJson NVARCHAR(MAX) NULL,
        SubmittedAt DATETIME2 NOT NULL DEFAULT GETDATE()
    );
END
GO

IF OBJECT_ID('dbo.ContactMessages', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.ContactMessages (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        Name NVARCHAR(100) NOT NULL,
        Email NVARCHAR(150) NOT NULL,
        Subject NVARCHAR(200) NOT NULL,
        Message NVARCHAR(MAX) NOT NULL,
        SubmittedAt DATETIME2 NOT NULL DEFAULT GETDATE()
    );
END
GO

-- Seed Exams (idempotent)
MERGE dbo.Exams AS target
USING (VALUES
    ('c',    'C Language - MCQ Question Paper', 10),
    ('c++',  'C++ Language - MCQ Question Paper', 10),
    ('java', 'Java - MCQ Question Paper', 10),
    ('web',  'Web Technologies - MCQ Question Paper', 10)
) AS source (ExamCode, Title, TotalMarks)
ON target.ExamCode = source.ExamCode
WHEN MATCHED THEN
    UPDATE SET Title = source.Title, TotalMarks = source.TotalMarks
WHEN NOT MATCHED THEN
    INSERT (ExamCode, Title, TotalMarks) VALUES (source.ExamCode, source.Title, source.TotalMarks);
GO

-- Seed ExamQuestions (idempotent)
MERGE dbo.ExamQuestions AS target
USING (VALUES
    -- C Language
    ('c', 1,  'Which of the following is a valid C identifier?', '123var', 'var_123', '@value', '$count', 'var_123'),
    ('c', 2,  'The format specifier %f in printf is used for:', 'Integer', 'Float', 'Character', 'String', 'Float'),
    ('c', 3,  'What will be the output? int a = 5; printf("%d", a++ + ++a);', '11', '12', 'Undefined behavior', '13', 'Undefined behavior'),
    ('c', 4,  'malloc() is defined in:', 'stdlib.h', 'stdio.h', 'malloc.h', 'string.h', 'stdlib.h'),
    ('c', 5,  'Operator to access structure members via pointer:', '.', '->', '*', '&', '->'),
    ('c', 6,  'Default return type of a function in C:', 'int', 'float', 'void', 'double', 'int'),
    ('c', 7,  'Loop that executes at least once:', 'for', 'while', 'do-while', 'None', 'do-while'),
    ('c', 8,  'sizeof(char) returns:', '2', '1', 'Depends on compiler', '0', '1'),
    ('c', 9,  'Keyword for constants:', 'constant', 'const', '#constant', 'final', 'const'),
    ('c', 10, 'Function to compare two strings:', 'strcmp()', 'strcomp()', 'compare()', 'strncmp()', 'strcmp()'),

    -- C++ Language
    ('c++', 1,  'Which feature of OOP allows using the same function name for different tasks?', 'Encapsulation', 'Polymorphism', 'Inheritance', 'Abstraction', 'Polymorphism'),
    ('c++', 2,  'Which of the following is not a valid access specifier in C++?', 'private', 'protected', 'public', 'friend', 'friend'),
    ('c++', 3,  'Which operator is overloaded for object assignment in C++?', '+', '=', '==', '->', '='),
    ('c++', 4,  'Which keyword is used to declare a constant in C++?', 'const', '#define', 'constant', 'final', 'const'),
    ('c++', 5,  'Which function is automatically called when an object is created?', 'Destructor', 'Constructor', 'Operator()', 'Init()', 'Constructor'),
    ('c++', 6,  'Which of these is used for dynamic memory allocation in C++?', 'malloc()', 'calloc()', 'new', 'alloc()', 'new'),
    ('c++', 7,  'Which operator is used to access members of a class through a pointer?', '->', '.', '*', '&', '->'),
    ('c++', 8,  'Which feature of OOP is demonstrated by function overriding?', 'Abstraction', 'Encapsulation', 'Runtime Polymorphism', 'Data hiding', 'Runtime Polymorphism'),
    ('c++', 9,  'Which header file is needed for using cout and cin?', 'stdio.h', 'iostream', 'conio.h', 'streamio', 'iostream'),
    ('c++', 10, 'Which symbol is used for the scope resolution operator?', '.', '->', '::', ':', '::'),

    -- Java
    ('java', 1,  'Which keyword is used to inherit a class in Java?', 'implement', 'extends', 'inherits', 'derive', 'extends'),
    ('java', 2,  'Which of these is not a primitive data type in Java?', 'int', 'boolean', 'String', 'float', 'String'),
    ('java', 3,  'Which method is the entry point of a Java program?', 'start()', 'main()', 'run()', 'init()', 'main()'),
    ('java', 4,  'Which access modifier makes a member accessible only within its class?', 'public', 'private', 'protected', 'default', 'private'),
    ('java', 5,  'Which of these is used for garbage collection in Java?', 'delete()', 'free()', 'finalize()', 'dispose()', 'finalize()'),
    ('java', 6,  'Which of the following is a reserved keyword in Java?', 'goto', 'constant', 'sizeof', 'typedef', 'goto'),
    ('java', 7,  'Which package contains the Scanner class?', 'java.util', 'java.io', 'java.net', 'java.text', 'java.util'),
    ('java', 8,  'Which keyword is used to prevent method overriding?', 'static', 'final', 'private', 'const', 'final'),
    ('java', 9,  'Which operator is used to compare two values in Java?', '=', '==', 'equals', 'compare', '=='),
    ('java', 10, 'Which exception is thrown when dividing by zero?', 'IOException', 'ArithmeticException', 'NullPointerException', 'NumberFormatException', 'ArithmeticException'),

    -- Web Technologies
    ('web', 1,  'Which HTML tag is used to create a hyperlink?', '<link>', '<a>', '<href>', '<hyper>', '<a>'),
    ('web', 2,  'Which CSS property is used to change text color?', 'font-color', 'color', 'text-color', 'bgcolor', 'color'),
    ('web', 3,  'Which HTML attribute specifies an image source?', 'link', 'src', 'href', 'image', 'src'),
    ('web', 4,  'Which of the following is not a valid HTTP method?', 'GET', 'POST', 'SEND', 'PUT', 'SEND'),
    ('web', 5,  'Which JavaScript method is used to display an alert box?', 'alert()', 'msg()', 'message()', 'notify()', 'alert()'),
    ('web', 6,  'Which tag is used to define a table row in HTML?', '<td>', '<tr>', '<th>', '<table>', '<tr>'),
    ('web', 7,  'Which CSS property is used to change the background color?', 'bgcolor', 'background-color', 'color-background', 'backcolor', 'background-color'),
    ('web', 8,  'Which HTML5 element is used for drawing graphics?', '<canvas>', '<draw>', '<svg>', '<graphic>', '<canvas>'),
    ('web', 9,  'Which symbol is used for ID selector in CSS?', '.', '#', '*', '&', '#'),
    ('web', 10, 'Which JavaScript keyword declares a variable?', 'var', 'int', 'declare', 'letvar', 'var')
) AS source (ExamCode, QuestionNumber, QuestionText, OptionA, OptionB, OptionC, OptionD, CorrectAnswer)
ON target.ExamCode = source.ExamCode AND target.QuestionNumber = source.QuestionNumber
WHEN MATCHED THEN
    UPDATE SET
        QuestionText = source.QuestionText,
        OptionA = source.OptionA,
        OptionB = source.OptionB,
        OptionC = source.OptionC,
        OptionD = source.OptionD,
        CorrectAnswer = source.CorrectAnswer
WHEN NOT MATCHED THEN
    INSERT (ExamCode, QuestionNumber, QuestionText, OptionA, OptionB, OptionC, OptionD, CorrectAnswer)
    VALUES (source.ExamCode, source.QuestionNumber, source.QuestionText, source.OptionA, source.OptionB, source.OptionC, source.OptionD, source.CorrectAnswer);
GO
