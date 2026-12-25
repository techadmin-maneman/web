// Common first and family names, in small letters: how a name nobody holds is told from a word in a text that begins with
// it, or is typed small (./names-in-text.ts). They are of nobody we know. A name that is an everyday word too, such as
// "Will" or "Sunny", is left out.

const FIRST = [
  "aarav aarti aastha abdul abha abhay abhijeet abhijit abhilash abhimanyu abhinav abhishek adarsh aditi aditya adwait",
  "agastya ahmed aisha aishwarya ajay ajit akanksha akash akhil akhilesh akshay alia alka alok amar amarjeet ambika",
  "ameer amir amisha amit amita amitabh amrita amruta anamika ananya aniket anil anirudh anita anjali anjana anju ankit",
  "ankita ankur anmol anshul anshika anu anuj anupam anuradha anurag anushka aparna archana archit arjun armaan arnav arpit",
  "arpita arun aruna arvind aryan asha ashish ashok ashutosh ashwin asif atul avinash avni ayaan ayesha ayush ayushi",
  "babita balraj balwinder barkha bharat bharti bhavesh bhavna bhavya bhupinder bhuvan bimal bindu brijesh chandan",
  "chandni charu chetan chetna chirag chitra daksh daljeet darshan deep deepa deepak deepali deepika deepti devansh",
  "devendra devesh devika devraj dhananjay dharmendra dheeraj dhruv dilip dimple dinesh divya divyanshu diya esha",
  "farah farhan fatima gagan ganesh garima gaurav gauri gautam gayatri geeta girish gopal govind gulshan gunjan gurdeep",
  "gurpreet gurmeet hardik hariom harish harjeet harkirat harpreet harsh harsha harshit harshita harvinder heena hema",
  "hemant himani himanshu hitesh imran inder ira irfan ishaan ishan ishika ishita ishwar jagdish jasleen jasmeet jaspreet",
  "jaswinder jatin jaya jayant jayesh jeevan jignesh jitendra juhi jyoti jyotsna kabir kailash kajal kamal kamla kamlesh",
  "kanika kapil karan karishma karthik kartik karuna kashish kavita kavya ketan khushboo kiran kishore komal krishna",
  "kritika kunal kusum lakshay lakshmi lalit lata laxmi lokesh madhav madhu madhuri mahendra mahesh mahima mamta manav",
  "mandeep manisha manish manju manjeet manoj mansi manu mayank mayur meena meenakshi meenal meera megha mehak mehul",
  "milind mitali mithun mohan mohit mohammad mohammed monika mridul mudit mukesh mukul munish muskan naina nakul naman",
  "namita namrata nandini narayan narendra naresh naveen naveed navneet navya neelam neeraj neeru neeta neetu neha nidhi",
  "nikhil nikita nilesh nimisha nirmal nirmala nisha nishant nishtha nitesh nithya nitin nitish nupur ojas omkar pallavi",
  "pankaj paras parth parul pawan payal piyush pooja poonam prabhat prachi pradeep prakash pramod pranav pranay",
  "prashant prateek pratik pratiksha praveen preeti prem prerna preetam priyanka priya puja pulkit puneet purnima",
  "radha radhika raghav raghu rahul raj raja rajat rajeev rajesh rajendra rajinder rajiv rajni raju rakesh ram raman",
  "ramesh rani ranjan ranjit ranjeet rashi rashmi raveena ravi ravinder reena rekha renu renuka reshma richa rihaan rishabh",
  "rishi ritika ritesh ritu riya rohan rohini rohit ronak roopa ruchi ruchika rupali rupesh sachin sagar sahil saif",
  "sakshi salman sameer samir samiksha sandeep sangeeta sanjana sanjay sanjeev sanket santosh sapna sarika sarita satish",
  "satyam saurabh sourabh savita seema shabnam shailesh shalini shankar sharad shashank shashi sheetal shikha shilpa",
  "shipra shivam shivani shiv shobha shraddha shreya shreyas shruti shubham shweta siddharth siddhi simran smita smriti",
  "sneha sohail sonal sonali sonam sonia sonu soumya sourav srishti sudha sudhir suhani sujata suman sumit sumeet sunil",
  "sunita suraj surbhi surender surendra suresh surinder sushant sushil sushma swapnil swati tanisha tanmay tanu tanuj",
  "tanvi tanya tarun tejas trisha tushar uday ujjwal uma umesh urmila urvashi utkarsh vaibhav vaishali vandana vansh",
  "varsha varun vedant venkat vibha vicky vidya vidhi vijay vikas vikram vikrant vimal vinay vineet vinod vipin vipul",
  "virat virender vishakha vishal vishnu vivek yamini yash yashika yogesh yuvraj zaheer zain zara zoya",
  "alex andrew anthony david george james john joseph kevin maria mary michael paul peter rachel robert sam sarah",
  "stephen steven susan thomas",
];
const FAMILY = [
  "agarwal aggarwal agrawal ahluwalia ahuja anand arora awasthi babbar bajaj bansal banerjee bagga bakshi basu bedi",
  "bhalla bhandari bhardwaj bhargava bhasin bhatia bhatnagar bhatt bhattacharya bhushan bisht bose chadha chakraborty",
  "chandra chatterjee chaturvedi chaudhary chauhan chawla chhabra chopra choudhary chowdhury dalal das dasgupta deshmukh",
  "deshpande desai dewan dhawan dhillon dixit dubey dutta fernandes gandhi ganguly garg ghosh gill goel goyal grover",
  "gulati gupta handa hegde hussain iyengar iyer jain jaiswal jha jindal johar joshi kakkar kalra kapadia kapoor kapur",
  "kaul kaur kaushik khan khandelwal khanna kohli kothari kulkarni kumar kumari lal luthra madan mahajan malhotra malik",
  "mathur mehra mehrotra mehta menon mishra misra mittal mukherjee nagpal naidu nair nanda narang nath nayar negi oberoi",
  "pandey pandit pant patel pathak patil pillai prasad puri qureshi raghavan rajput rana rao rastogi rathore rawat reddy",
  "roy sachdeva sahni saini saluja sandhu saxena sehgal sen sethi seth shah shaikh sharma shekhar shetty shukla sidhu singh",
  "singhal sinha sodhi sood soni srivastava subramanian suri swaminathan talwar tandon taneja thakur thapar tiwari trivedi",
  "tyagi upadhyay varma verma vohra wadhwa walia yadav",
];

export const COMMON_NAMES: ReadonlySet<string> = new Set([...FIRST, ...FAMILY].flatMap((line) => line.split(" ")));
